//
//  TrackingStore+Entries.swift
//  TimeHex
//

import Foundation

extension TrackingStore {
    // MARK: - Flow actions

    /// Starts tracking in `bucketId`. A running flow is closed into an entry
    /// first, so this doubles as "switch". No guard: whatever is running when
    /// the request lands is banked, even a timer switched on another device.
    func startFlow(bucketId: Int, description: String = "", tagIds: [Int] = []) async {
        let started = await run(fallback: "Couldn't start the timer.") {
            try await self.client.startFlow(
                bucketId: bucketId,
                description: description,
                tagIds: tagIds
            ).outcome
        }

        if started {
            recents.record(bucketId)
        }
    }

    /// Rewrites the running flow in place (wrong bucket, description or tags);
    /// nothing is banked. `observed` (the sheet's flow; the one on screen when
    /// nil) guards it: refused once that timer has stopped, switched or split.
    func adjustFlow(bucketId: Int, description: String, tagIds: [Int], observed: CurrentFlow? = nil) async {
        let opened = observed ?? flow
        let expectedFlowId = opened.id
        // Tags only when the selection changed, as the web does: resending the
        // set the sheet opened with would remove a tag added on another device
        // meanwhile.
        let newTags: [Int]? = Set(tagIds) == Set(opened.tags) ? nil : tagIds
        let updated = await run(fallback: "Couldn't update the timer.") {
            // `flow/replace` replaces the whole tag set when given one (an
            // empty list clears it) and leaves tags unchanged when omitted.
            try await self.client.replaceFlow(
                bucketId: bucketId,
                description: description,
                tagIds: newTags,
                expectedFlowId: expectedFlowId
            ).outcome
        }

        if updated {
            recents.record(bucketId)
        }
    }

    /// Banks everything up to `splitPoint` as an entry and keeps tracking from
    /// there, optionally in a different bucket.
    /// `observed` guards it as in `adjustFlow`.
    func splitFlow(
        at splitPoint: Date,
        bucketId: Int? = nil,
        description: String? = nil,
        observed: CurrentFlow? = nil
    ) async {
        let expectedStartTime = (observed ?? flow).startSeconds
        let split = await run(fallback: "Couldn't split the timer.") {
            try await self.client.splitFlow(
                at: splitPoint,
                bucketId: bucketId,
                description: description,
                expectedStartTime: expectedStartTime
            ).outcome
        }

        if split, let bucketId {
            recents.record(bucketId)
        }
    }

    // MARK: - Entry actions

    /// Adds a completed entry by hand.
    func createEntry(_ draft: EntryDraft) async -> ActionOutcome {
        guard let bucketId = draft.bucketId, draft.isValid else {
            return ActionOutcome(success: false, message: draft.intervalProblem() ?? "Choose a bucket.")
        }

        let created = await perform(fallback: "Couldn't create the entry.") {
            try await self.client.createEntry(
                bucketId: bucketId,
                start: draft.start,
                end: draft.end,
                description: draft.description,
                tagIds: draft.tagIds
            ).outcome
        }

        if created.isUnconfirmed {
            // Refresh for users who close the editor to check before retrying.
            await refresh()
            return .unconfirmedCreate
        }
        if created.success {
            recents.record(bucketId)
        }
        return created
    }

    /// Saves `draft` over `entry`, the entry as it was when the editor opened.
    ///
    /// Only the fields the user changed are sent, each with the value `entry`
    /// held, so the server keeps every other field as stored and refuses the
    /// edit if one of these was changed on another device meanwhile (#316).
    /// That refusal comes back like any other: the editor shows its message
    /// and the entries are re-read, so the list shows the entry as it is now.
    func updateEntry(_ entry: Entry, to draft: EntryDraft) async -> ActionOutcome {
        guard draft.bucketId != nil, draft.isValid else {
            return ActionOutcome(success: false, message: draft.intervalProblem() ?? "Choose a bucket.")
        }

        let edit = draft.edit(from: entry)
        guard !edit.isEmpty else { return ActionOutcome(success: true, message: "") }

        return await perform(fallback: "Couldn't save the entry.") {
            try await self.client.editEntry(id: entry.id, edit).outcome
        }
    }

    func deleteEntry(id: Int) async -> ActionOutcome {
        await perform(fallback: "Couldn't delete the entry.") {
            try await self.client.deleteEntry(id: id).outcome
        }
    }

    /// Replaces an entry with two entries meeting at `splitPoint`.
    func splitEntry(id: Int, at splitPoint: Date) async {
        await run(fallback: "Couldn't split the entry.") {
            try await self.client.splitEntry(id: id, at: splitPoint).outcome
        }
    }
}
