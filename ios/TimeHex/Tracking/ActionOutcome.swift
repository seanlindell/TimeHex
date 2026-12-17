/// The domain outcome of a mutating call, flattened so callers can treat a
/// thrown `APIError` and an `ActionResult` with `Success == false` the same way.
nonisolated struct ActionOutcome {
    let success: Bool
    /// Developer-facing for most endpoints, but the closest thing to a
    /// validation message the API offers — see `TrackingStore.run`.
    let message: String
}

extension ActionResult {
    var outcome: ActionOutcome {
        ActionOutcome(success: success, message: message)
    }
}
