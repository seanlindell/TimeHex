//
//  FlowPushRegistrar.swift
//  TimeHex
//

import ActivityKit
import Foundation

/// Keeps the server supplied with the tokens it needs to push timer changes to
/// this device's Live Activity.
///
/// There are two: one that starts an activity (iOS 17.2 and later), which the
/// device has whether or not anything is showing, and one that updates and ends
/// the activity that is showing, which is new for each activity. ActivityKit
/// hands them out when it likes and may replace them, so everything that could
/// mean a change — a token, an activity appearing or ending, a sign-in, the app
/// coming forward — calls `reconcile()`, which compares what the device has now
/// with what the server was last given and sends the difference.
///
/// A server that isn't set up to push says so (`GET /api/auth/providers`) and
/// is sent nothing. `FlowRefreshTask` and reconcile-on-read then do the work
/// they did before there was push.
actor FlowPushRegistrar {
    static let shared = FlowPushRegistrar()

    /// What the device has to offer at one moment.
    nonisolated struct Tokens: Equatable, Sendable {
        var start: String?
        var update: String?

        /// Nothing while the user has Live Activities turned off, so that the
        /// server stops sending their timer to Apple for nobody to see.
        static var current: Tokens {
            guard FlowActivityController.isEnabled else { return Tokens() }

            var tokens = Tokens(update: FlowActivityController.current?.pushToken?.hexadecimal)
            if #available(iOS 17.2, *) {
                tokens.start = Activity<FlowActivityAttributes>.pushToStartToken?.hexadecimal
            }
            return tokens
        }
    }

    private let store: FlowPushRegistrationStore
    private var isRunning = false
    private var isDirty = false
    private var watched: Set<String> = []

    init(store: FlowPushRegistrationStore = FlowPushRegistrationStore()) {
        self.store = store
    }

    // MARK: - Watching ActivityKit

    /// Call while the app launches. A push that starts an activity also starts
    /// the app in the background, for just long enough to hand over the new
    /// activity's token, and only a sequence already being read delivers it.
    nonisolated func observe() {
        if #available(iOS 17.2, *) {
            Task {
                for await _ in Activity<FlowActivityAttributes>.pushToStartTokenUpdates {
                    await reconcile()
                }
            }
        }
        Task {
            for await _ in ActivityAuthorizationInfo().activityEnablementUpdates {
                await reconcile()
            }
        }
        Task {
            for activity in Activity<FlowActivityAttributes>.activities {
                await watch(activity)
            }
            for await activity in Activity<FlowActivityAttributes>.activityUpdates {
                await watch(activity)
            }
        }
    }

    private func watch(_ activity: Activity<FlowActivityAttributes>) async {
        guard watched.insert(activity.id).inserted else { return }

        Task {
            for await _ in activity.pushTokenUpdates {
                await reconcile()
            }
        }
        Task {
            for await state in activity.activityStateUpdates where !state.takesUpdates {
                // Its token is spent. Without this the server would try it for
                // the next timer, instead of starting a new activity.
                await reconcile()
            }
        }
        await reconcile()
    }

    // MARK: - Telling the server

    /// Brings the server up to date with this device. Safe to call at any time
    /// and as often as wanted: with nothing to say, it sends nothing. Failures
    /// are dropped, because the next call tries again.
    func reconcile() async {
        // One pass at a time: two would post the same token twice, or an old
        // one after a new one. A call during a pass is another pass after it.
        guard !isRunning else {
            isDirty = true
            return
        }
        isRunning = true
        defer { isRunning = false }

        repeat {
            isDirty = false
            await pass()
        } while isDirty
    }

    private func pass() async {
        let environment = APIEnvironment.default
        let tokenStore = KeychainDeviceTokenStore()

        guard let credential = tokenStore.token(for: environment), let client = SharedAPIClient.make() else {
            // Signing out revokes the key and the tokens with it, but only
            // when the server could be reached. If not, it still starts the old
            // account's timers here, for whoever is holding the phone now.
            if let registration = store.load(), registration.owner == nil {
                await FlowActivityController.end()
            }
            return
        }

        let isNewlyCovered = await register(.current, for: credential.owner, with: client)
        if isNewlyCovered {
            // The timer may have changed between the push that started this
            // activity and now, when the server had no token to say so with.
            // From here on it does, so one read closes the gap.
            await TrackingSync.refreshFlow(client: client)
        }
    }

    /// Sends the server what it doesn't have of `tokens`, and takes back what
    /// is no longer good. What fails stays on record as it was, so the next
    /// `reconcile()` tries it again.
    ///
    /// - Returns: whether the showing activity was unknown to the server until
    ///   now, and is known to it from here on.
    func register(_ tokens: Tokens, for owner: String, with client: APIClient, asOf now: Date = Date()) async -> Bool {
        var known = store.load() ?? FlowPushRegistration()
        if known.owner != owner {
            known = FlowPushRegistration(owner: owner)
        }
        let before = known.updateToken

        // Both are sent again then, known or not.
        let isExpired = known.isExpired(asOf: now)
        if isExpired {
            guard let providers = try? await client.authProviders() else { return false }
            known.isOffered = providers.applePush
        }

        let sentStart = await send(tokens.start, as: .start, in: &known, again: isExpired, with: client)
        let sentUpdate = await send(tokens.update, as: .update, in: &known, again: isExpired, with: client)
        if isExpired, sentStart, sentUpdate {
            known.confirmedAt = now
        }

        // Signed out while this was under way, so there is nothing to record.
        guard store.isCurrent(owner) else { return false }
        store.save(known)
        return known.updateToken != nil && known.updateToken != before
    }

    /// Settles one kind of token with the server and notes in `known` what it
    /// has afterwards.
    ///
    /// - Returns: false when the server couldn't be told.
    private func send(
        _ token: String?,
        as kind: PushTokenKind,
        in known: inout FlowPushRegistration,
        again: Bool,
        with client: APIClient
    ) async -> Bool {
        let path: WritableKeyPath<FlowPushRegistration, String?> = switch kind {
        case .start: \.startToken
        case .update: \.updateToken
        }

        if let token {
            guard known.isOffered, again || token != known[keyPath: path] else { return true }
            let result = try? await client.registerPushToken(token, kind: kind)
            guard result?.success == true else { return false }
        } else if let old = known[keyPath: path] {
            // Even while the server doesn't push: it still has the token, and
            // may be set up to push again.
            guard await (try? client.deletePushToken(old)) != nil else { return false }
        }
        known[keyPath: path] = token
        return true
    }
}
