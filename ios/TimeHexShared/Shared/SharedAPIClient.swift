//
//  SharedAPIClient.swift
//  TimeHex
//

import Foundation

/// Builds an `APIClient` outside the app's `SessionStore`.
///
/// The widget's timeline provider and the App Intents run in processes that
/// have no session layer to inherit from — there is no `SessionStore`, no
/// `RootView`, nothing but the device token in the shared keychain. When it is
/// missing the caller is signed out, which is a state to *render* ("Open TimeHex
/// to sign in"), not an error to throw.
nonisolated enum SharedAPIClient {
    /// Nil when no device token is stored, i.e. nobody is signed in.
    static func make(
        tokenStore: any DeviceTokenStoring = KeychainDeviceTokenStore(),
        environment: APIEnvironment = .default
    ) -> APIClient? {
        guard tokenStore.token(for: environment) != nil else { return nil }

        return APIClient(
            environment: environment,
            // No `onUnauthorized`: these processes have no sign-in screen to
            // show and must not clear the token out from under the app. A 401
            // surfaces as `APIError.unauthorized`, which the widget and the
            // background poll answer by clearing what they show
            // (`TrackingSync.credentialRejected`); the app signs out on its own
            // next request.
            //
            // Scoped to `environment` like the app's client, so one kept by a
            // timeline or an intent across a server change can't carry the new
            // server's token to the old one.
            tokenProvider: { tokenStore.token(for: environment)?.key }
        )
    }
}

/// Fetches everything the widgets draw, in one round of parallel requests.
///
/// Lives in the shared layer because both sides use it: the widget extension
/// calls it to build a timeline, and the app calls it after a mutation to
/// refresh the cached snapshot the *next* timeline will fall back to.
nonisolated struct TrackingSnapshotLoader: @unchecked Sendable {
    let client: APIClient
    private let recents: BucketRecents

    init(client: APIClient, recents: BucketRecents = BucketRecents()) {
        self.client = client
        self.recents = recents
    }

    /// - Throws: `APIError` if the flow or goals request fails. The overall
    ///   percentage is best-effort: it is one number on one widget, and losing
    ///   it shouldn't cost the timeline the flow it also carries.
    func fetch(
        capturedAt: Date = Date(),
        onPartialFlow: (@Sendable (CurrentFlow) async -> Void)? = nil
    ) async throws -> TrackingSnapshot {
        async let flowRequest = client.currentFlow()
        async let goalsRequest = client.goalProgress()
        async let bucketsRequest = client.buckets()
        async let percentageRequest: Double? = try? await client.todayPercentage()

        let flow = try await flowRequest
        let goals: [GoalProgress]
        let buckets: [Bucket]
        do {
            (goals, buckets) = try await (goalsRequest, bucketsRequest)
        } catch APIError.unauthorized {
            throw APIError.unauthorized
        } catch {
            // A stopped timer is still authoritative if a separate report failed.
            if !Task.isCancelled {
                await onPartialFlow?(flow)
            }
            throw error
        }
        let percentage = await percentageRequest

        return TrackingSnapshot(
            flow: flow,
            goals: goals,
            overallPercentage: percentage,
            orderedBuckets: BucketOrdering.order(buckets, recentIds: recents.ids),
            capturedAt: capturedAt
        )
    }
}
