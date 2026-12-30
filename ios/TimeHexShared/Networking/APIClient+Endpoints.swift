//
//  APIClient+Endpoints.swift
//  TimeHex
//

import Foundation

/// Typed accessors for the endpoints the M2/M3 screens need, so callers never
/// hand-write a path. Grouped to match `server/api/`.
extension APIClient {
    // MARK: - Buckets & tags

    func buckets() async throws -> [Bucket] {
        try await get("bucket/all")
    }

    func deletedBuckets() async throws -> [Bucket] {
        try await get("bucket/alldeleted")
    }

    func tags() async throws -> [Tag] {
        try await get("tag/all")
    }

    // MARK: - Flow reads

    func currentFlow() async throws -> CurrentFlow {
        try await get("flow/current")
    }

    // MARK: - Flow control

    /// Starts a flow in `bucketId`.
    ///
    /// If a flow is already running the server **saves it as a completed entry
    /// first**, moves its tags onto that entry, and restarts the same row in the
    /// new bucket — so this is both "start" and "switch to another bucket".
    /// Contrast `replaceFlow`, which discards the elapsed time.
    @discardableResult
    func startFlow(
        bucketId: Int,
        description: String? = nil,
        tagIds: [Int] = [],
        startTime: Date? = nil
    ) async throws -> ActionResult<NoResponseObject> {
        try await post(
            "flow/new",
            body: FlowRequest(
                timeBucketId: bucketId,
                description: description,
                startTime: startTime.map(Epoch.seconds(from:)),
                newTags: tagIds
            )
        )
    }

    /// Rewrites the running flow in place: the elapsed time carries over and
    /// nothing is saved as an entry. Use it to fix a flow started in the wrong
    /// bucket, or to change its description or tags.
    ///
    /// `description` is written as-is, so passing nil **clears** the flow's
    /// description. Passing `tagIds: nil` omits `newTags` and leaves the flow's
    /// tags unchanged; a non-nil list replaces them (an empty list clears them).
    ///
    /// `expectedFlowId` is the `CurrentFlow.id` the user was looking at. With
    /// it the server refuses (`Success == false`) once that timer has stopped,
    /// switched or split, instead of writing the edit onto whatever runs now.
    @discardableResult
    func replaceFlow(
        bucketId: Int,
        description: String?,
        tagIds: [Int]?,
        startTime: Date? = nil,
        expectedFlowId: Int? = nil
    ) async throws -> ActionResult<NoResponseObject> {
        try await post(
            "flow/replace",
            body: FlowRequest(
                timeBucketId: bucketId,
                description: description,
                startTime: startTime.map(Epoch.seconds(from:)),
                newTags: tagIds,
                expectedFlowId: expectedFlowId
            )
        )
    }

    /// Closes the running flow as an entry and starts nothing in its place.
    ///
    /// `expectedStartTime` is the start of the timer the caller means to stop
    /// (`CurrentFlow.startSeconds`). With it the server refuses once a timer
    /// with a different start is running; without it, it stops whatever runs,
    /// which is what the app's Stop does.
    @discardableResult
    func stopFlow(expectedStartTime: Int? = nil) async throws -> ActionResult<NoResponseObject> {
        guard let expectedStartTime else {
            return try await post("flow/stop")
        }
        return try await post("flow/stop", body: StopFlowRequest(expectedStartTime: expectedStartTime))
    }

    /// Saves everything before `splitPoint` as an entry and keeps the flow
    /// running from there.
    ///
    /// `bucketId` nil keeps the current bucket; unlike `startFlow`, the flow's
    /// tags are *copied* onto the saved entry rather than moved off the flow.
    /// `expectedStartTime` guards it the way it guards `stopFlow`.
    @discardableResult
    func splitFlow(
        at splitPoint: Date,
        bucketId: Int? = nil,
        description: String? = nil,
        expectedStartTime: Int? = nil
    ) async throws -> ActionResult<NoResponseObject> {
        try await post(
            "flow/split",
            body: SplitFlowRequest(
                splitTimestamp: Epoch.seconds(from: splitPoint),
                timeBucketId: bucketId,
                description: description,
                expectedStartTime: expectedStartTime
            )
        )
    }

    /// Adds one tag to the running flow. A tag already on the flow is a no-op.
    @discardableResult
    func addTagToFlow(tagId: Int) async throws -> ActionResult<NoResponseObject> {
        try await post("flow/add-tag", body: FlowTagRequest(tagId: tagId))
    }

    /// Removes every tag from the running flow.
    @discardableResult
    func clearFlowTags() async throws -> ActionResult<NoResponseObject> {
        try await post("flow/clear-tags")
    }

    // MARK: - Entries

    /// Today's completed entries in the *account* timezone.
    ///
    /// Real entries only — no entry endpoint includes the running flow any more,
    /// so every `Id` here is safe to pass to `entry/edit`, `entry/delete`, and
    /// `entry/split`. Fetch the flow separately with `currentFlow()`.
    func todayEntries() async throws -> [Entry] {
        try await get("entry/today")
    }

    /// Creates a manual entry. `ResponseObject` is the new entry's id.
    ///
    /// The server rejects a non-positive duration, a bucket the account doesn't
    /// own, and any tag it doesn't own, all as `Success == false`.
    @discardableResult
    func createEntry(
        bucketId: Int,
        start: Date,
        end: Date,
        description: String? = nil,
        tagIds: [Int] = []
    ) async throws -> ActionResult<Int> {
        try await post(
            "entry/create",
            body: CreateEntryRequest(
                timeBucketId: bucketId,
                startTime: Epoch.seconds(from: start),
                endTime: Epoch.seconds(from: end),
                description: description,
                newTags: tagIds
            ),
            expecting: Int.self
        )
    }

    /// Edits an entry: writes only the fields `edit` carries, and asks the
    /// server to refuse the write if any of them no longer holds the value it
    /// had when the entry was opened (#316). A field left out keeps whatever is
    /// stored, so this edit cannot undo one made on another device meanwhile.
    @discardableResult
    func editEntry(id: Int, _ edit: EntryEdit) async throws -> ActionResult<NoResponseObject> {
        try await post("entry/edit", body: EditEntryRequest(id: id, edit: edit))
    }

    @discardableResult
    func deleteEntry(id: Int) async throws -> ActionResult<NoResponseObject> {
        try await post("entry/delete", body: IdRequest(id: id))
    }

    /// Replaces an entry with two entries meeting at `splitPoint`, both carrying
    /// the original's bucket, description, and tags.
    @discardableResult
    func splitEntry(id: Int, at splitPoint: Date) async throws -> ActionResult<NoResponseObject> {
        try await post("entry/split", body: SplitEntryRequest(id: id, splitTimestamp: Epoch.seconds(from: splitPoint)))
    }

    /// Entries for one day (`yyyy-MM-dd` in the **account** timezone), with
    /// tags — the same shape as `todayEntries()`.
    ///
    /// Which day an entry lands in is decided by the account's entry-split
    /// setting server-side, so this is not simply "entries whose start time is
    /// that day".
    func entries(onDay day: String) async throws -> [Entry] {
        try await get("entry/summary", query: [URLQueryItem(name: "date", value: day)])
    }

    // MARK: - Goals

    /// Today's per-goal progress, **including** the running flow's elapsed time.
    func goalProgress() async throws -> [GoalProgress] {
        try await get("goal/progress")
    }

    // MARK: - Reporting

    /// One day's report: its entries, per-goal statuses, and overall percentage.
    ///
    /// `day` is `yyyy-MM-dd` in the account timezone. An unparseable date comes
    /// back as a bare `null` with HTTP 200, hence the optional.
    func dayComposite(day: String) async throws -> DayComposite? {
        try await get(
            "composite/day",
            query: [URLQueryItem(name: "date", value: day)],
            as: DayComposite?.self
        )
    }

    /// Today's overall goal-completion percentage — the number the web
    /// dashboard's "Goal Progress" circle shows.
    func todayPercentage() async throws -> Double {
        try await get("composite/percentage", as: DayPercentage.self).percentage
    }

    /// Cached goal summaries for every day from `start` to `end` inclusive.
    ///
    /// The response carries no dates: it is one element per day in order, so
    /// the caller has to pair it back up with the days it asked for.
    func dayRecords(from start: String, to end: String) async throws -> [DayRecord] {
        try await get("record/days", query: [
            URLQueryItem(name: "startDate", value: start),
            URLQueryItem(name: "endDate", value: end),
        ])
    }

    /// The most-tracked bucket per hour across a date range.
    func hourlyHeatmap(from start: String, to end: String) async throws -> HourlyHeatmap {
        try await get("entry/heatmap", query: [
            URLQueryItem(name: "startDate", value: start),
            URLQueryItem(name: "endDate", value: end),
        ])
    }

    // MARK: - Settings & timezone

    func settings() async throws -> UserSettings {
        try await get("user/settings")
    }

    /// Changes one setting. A refusal comes back as `Success == false` with a
    /// `Message` fit to show.
    func updateSettings(_ change: UserSettings.Change) async throws -> ActionResult<NoResponseObject> {
        try await post("user/settings", body: SettingsChangeRequest(change: change))
    }

    /// The account's saved timezone. Returns nil when the account has none set.
    func userTimezone() async throws -> UserTimezone? {
        try await get("user/timezone", as: UserTimezone?.self)
    }

    /// Updates the account timezone by IANA name (`America/Chicago`).
    func updateTimezone(name: String) async throws -> ActionResult<NoResponseObject> {
        try await post("user/timezone", body: TimezoneRequest(timezoneName: name))
    }

    func timezoneOptions() async throws -> [TimezoneOption] {
        try await get("utilities/timezones")
    }
}

// MARK: - Request bodies

private struct IdRequest: Encodable {
    let id: Int
}

/// Without `partial` the server also requires the email, the timezone and the
/// Entry Day Ownership.
private struct SettingsChangeRequest: Encodable {
    let change: UserSettings.Change

    enum CodingKeys: String, CodingKey {
        case partial, username, entryFillType, clockFormat
    }

    func encode(to encoder: any Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(true, forKey: .partial)
        switch change {
        case let .username(username): try container.encode(username, forKey: .username)
        case let .entryFillType(type): try container.encode(type.rawValue, forKey: .entryFillType)
        case let .clockFormat(format): try container.encode(format.rawValue, forKey: .clockFormat)
        }
    }
}

private struct TimezoneRequest: Encodable {
    let timezoneName: String
}

/// Shared by `flow/new` and `flow/replace`, which take the same body.
///
/// Nil members are omitted from the JSON entirely (synthesized `Encodable` uses
/// `encodeIfPresent`), which is what the endpoints' destructuring expects — an
/// explicit `null` and a missing key are the same `undefined` to them.
private struct FlowRequest: Encodable {
    let timeBucketId: Int
    let description: String?
    let startTime: Int?
    let newTags: [Int]?
    /// `flow/replace` only; nil (omitted) for `flow/new`.
    var expectedFlowId: Int?
}

private struct StopFlowRequest: Encodable {
    let expectedStartTime: Int
}

private struct SplitFlowRequest: Encodable {
    let splitTimestamp: Int
    let timeBucketId: Int?
    let description: String?
    let expectedStartTime: Int?
}

private struct FlowTagRequest: Encodable {
    let tagId: Int
}

private struct CreateEntryRequest: Encodable {
    let timeBucketId: Int
    let startTime: Int
    let endTime: Int
    let description: String?
    let newTags: [Int]
}

/// Only the fields `edit` carries, each with its `expected*` counterpart when
/// one is known. An absent key is how `entry/edit` knows to keep a field.
private struct EditEntryRequest: Encodable {
    let id: Int
    let edit: EntryEdit

    enum CodingKeys: String, CodingKey {
        case id, description, timeBucketId, startTime, endTime, newTags
        case expectedDescription, expectedTimeBucketId, expectedStartTime, expectedEndTime, expectedTags
    }

    func encode(to encoder: any Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(id, forKey: .id)
        try encode(edit.description, value: .description, expected: .expectedDescription, into: &container)
        try encode(edit.bucketId, value: .timeBucketId, expected: .expectedTimeBucketId, into: &container)
        try encode(edit.startTime, value: .startTime, expected: .expectedStartTime, into: &container)
        try encode(edit.endTime, value: .endTime, expected: .expectedEndTime, into: &container)
        try encode(edit.tagIds, value: .newTags, expected: .expectedTags, into: &container)
    }

    private func encode(
        _ change: EntryEdit.Change<some Encodable>?,
        value: CodingKeys,
        expected: CodingKeys,
        into container: inout KeyedEncodingContainer<CodingKeys>
    ) throws {
        guard let change else { return }
        try container.encode(change.value, forKey: value)
        try container.encodeIfPresent(change.expected, forKey: expected)
    }
}

private struct SplitEntryRequest: Encodable {
    let id: Int
    let splitTimestamp: Int
}
