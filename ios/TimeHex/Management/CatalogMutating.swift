//
//  CatalogMutating.swift
//  TimeHex
//

import Observation
import SwiftUI

/// Bumped whenever the account's buckets, tags, or goals are changed in-app.
///
/// The Track and Goals tabs cache those lists for the life of the session
/// (`AppShell` owns their stores so a tab switch doesn't refetch), which means
/// a bucket renamed in Settings would otherwise keep its old name on the Track
/// tab until the app was backgrounded. One shared counter, watched by the
/// shell, is enough: the management stores don't need to know who is listening,
/// and the listeners don't need to know which of the three changed.
@MainActor
@Observable
final class CatalogRevision {
    private(set) var value = 0

    func bump() {
        value += 1
    }
}

/// The mutation half of a management store.
///
/// All three stores (buckets, tags, goals) run a write the same way — refuse it
/// offline, flatten `ActionResult.Success == false` and a thrown `APIError`
/// into one user-facing message, then re-read and tell the rest of the app —
/// so that lives here once rather than three times.
///
/// The requirements are `get set` because `perform` writes them; `@Observable`
/// stored properties satisfy them and stay observable through the protocol.
@MainActor
protocol CatalogMutating: AnyObject {
    var connectivity: any ConnectivityReporting { get }
    /// True while a write is in flight, so the form can disable its controls.
    var isMutating: Bool { get set }
    /// User-facing copy for a failed write, shown as an alert.
    var actionError: String? { get set }
    /// What the rest of the app watches for bucket/tag/goal changes.
    var catalog: CatalogRevision { get }

    /// Re-reads this store's own data. Called after every successful write,
    /// because several of these endpoints change more than they were asked to
    /// (saving a goal replaces it with a new one, deleting a bucket moves it
    /// between two lists).
    func load() async
}

extension CatalogMutating {
    /// Runs one write and normalizes every way it can fail.
    ///
    /// - Returns: whether the action actually happened, for the callers that
    ///   need to dismiss a form only on success.
    @discardableResult
    func perform(fallback: String, _ action: @escaping () async throws -> ActionOutcome) async -> Bool {
        guard connectivity.isOnline else {
            actionError = "You're offline. TimeHex can't save changes until you're back online."
            return false
        }

        isMutating = true
        defer { isMutating = false }

        do {
            let outcome = try await action()
            guard outcome.success else {
                actionError = outcome.message.isEmpty ? fallback : outcome.message
                return false
            }
        } catch let error as APIError {
            actionError = error.userMessage
            return false
        } catch {
            actionError = fallback
            return false
        }

        await load()
        catalog.bump()
        return true
    }

    /// Drives the shared "couldn't do that" alert, clearing the message when it
    /// is dismissed.
    var actionErrorBinding: Binding<Bool> {
        actionErrorBinding(when: true)
    }

    /// A sheet and its underlying list share one store. Only the visible
    /// presenter should show or clear a failed write.
    func actionErrorBinding(when active: Bool) -> Binding<Bool> {
        Binding(
            get: { active && self.actionError != nil },
            set: {
                if active, !$0 {
                    self.actionError = nil
                }
            }
        )
    }
}

extension ActionResult where Response == String {
    /// `goaloverride/*` is the one family that puts **user-facing** copy in
    /// `ResponseObject` ("A reason is required.") and leaves `Message`
    /// developer-facing, so its outcome is built from the other field.
    var userFacingOutcome: ActionOutcome {
        ActionOutcome(success: success, message: responseObject ?? message)
    }
}
