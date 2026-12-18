//
//  APIClient+Management.swift
//  TimeHex
//

import Foundation

/// The write endpoints behind iOS M6's management screens: bucket, tag, goal,
/// and goal-override lifecycles.
///
/// Kept apart from `APIClient+Endpoints` because those are the endpoints the
/// tracking and reporting screens read every launch, and these are the ones a
/// user touches occasionally to reshape their setup.
extension APIClient {
    // MARK: - Buckets

    /// One bucket, deleted or not. Nil for an id the account doesn't own.
    func bucket(id: Int) async throws -> Bucket? {
        try await get("bucket/\(id)", as: Bucket?.self)
    }

    /// Creates a bucket. `code` is the 3–4 character label the pickers show.
    @discardableResult
    func createBucket(name: String, code: String, color: String) async throws -> ActionResult<NoResponseObject> {
        try await post("bucket/create", body: BucketRequest(id: nil, name: name, code: code, color: color))
    }

    /// Edits a bucket. A nil field is left out of the request, and the server
    /// keeps it as stored, so pass only the fields the user changed: a rename
    /// then cannot put back a color changed on another device (#316).
    @discardableResult
    func editBucket(
        id: Int,
        name: String? = nil,
        code: String? = nil,
        color: String? = nil
    ) async throws -> ActionResult<NoResponseObject> {
        try await post("bucket/edit", body: BucketRequest(id: id, name: name, code: code, color: color))
    }

    /// Soft-deletes a bucket: existing entries keep it, but no new flow can be
    /// started in it. Reversible with `restoreBucket`.
    @discardableResult
    func deleteBucket(id: Int) async throws -> ActionResult<NoResponseObject> {
        try await post("bucket/delete", body: ManagementIdRequest(id: id))
    }

    /// Un-deletes a soft-deleted bucket.
    @discardableResult
    func restoreBucket(id: Int) async throws -> ActionResult<NoResponseObject> {
        try await post("bucket/restore", body: ManagementIdRequest(id: id))
    }

    /// Erases a soft-deleted bucket and **everything that references it** —
    /// every entry logged against it, the running flow if it uses it, and its
    /// links to goals. Not reversible; call `bucketDeleteImpact` first so the
    /// confirmation can say how many entries go with it.
    @discardableResult
    func permanentlyDeleteBucket(id: Int) async throws -> ActionResult<NoResponseObject> {
        try await post("bucket/permanentdelete", body: ManagementIdRequest(id: id))
    }

    /// How many entries a permanent delete would take with it. Nil when the
    /// bucket isn't soft-deleted, which is also when the delete would fail.
    func bucketDeleteImpact(id: Int) async throws -> BucketDeleteImpact? {
        try await get("bucket/deleteimpact/\(id)", as: BucketDeleteImpact?.self)
    }

    // MARK: - Tags

    func tag(id: Int) async throws -> Tag? {
        try await get("tag/\(id)", as: Tag?.self)
    }

    @discardableResult
    func createTag(name: String, code: String, color: String) async throws -> ActionResult<NoResponseObject> {
        try await post("tag/create", body: TagRequest(id: nil, name: name, code: code, color: color))
    }

    /// Edits a tag. Like `editBucket`, a nil field is left out and kept as stored.
    @discardableResult
    func editTag(
        id: Int,
        name: String? = nil,
        code: String? = nil,
        color: String? = nil
    ) async throws -> ActionResult<NoResponseObject> {
        try await post("tag/edit", body: TagRequest(id: id, name: name, code: code, color: color))
    }

    /// Deletes a tag outright — tags have no soft-delete. It is removed from
    /// every entry and flow it was attached to.
    @discardableResult
    func deleteTag(id: Int) async throws -> ActionResult<NoResponseObject> {
        try await post("tag/delete", body: ManagementIdRequest(id: id))
    }

    // MARK: - Goals

    /// Every goal with a currently open period — the goals that count today.
    func goals() async throws -> [Goal] {
        try await get("goal/all")
    }

    /// One goal's editable fields, including its bucket ids. Nil for an id the
    /// account doesn't own.
    func goal(id: Int) async throws -> EditGoal? {
        try await get("goal/\(id)", as: EditGoal?.self)
    }

    /// A goal's min/max windows. Empty for an unknown goal — the endpoint
    /// answers `[]` rather than 404.
    func goalRanges(goalId: Int) async throws -> [GoalRange] {
        try await get("goal/ranges/\(goalId)")
    }

    @discardableResult
    func createGoal(_ input: GoalInput) async throws -> ActionResult<NoResponseObject> {
        try await post("goal/create", body: GoalRequest(id: nil, input: input))
    }

    /// Saves a goal — which on the server means **ending the current version
    /// and writing a new one**: the goal keeps its name but gets a new `id`,
    /// and the old row stays behind so past days still report against the
    /// bounds that were in force then.
    ///
    /// Two consequences for callers: refetch the list rather than patching the
    /// edited goal in place, and expect a goal override to stay attached to the
    /// version it was created for.
    ///
    /// Posting a superseded id — a form opened before the goal was edited on
    /// another device — comes back as `Success == false` with a reload message
    /// in `Message` rather than forking the goal into two live versions.
    @discardableResult
    func editGoal(id: Int, _ input: GoalInput) async throws -> ActionResult<NoResponseObject> {
        try await post("goal/edit", body: GoalRequest(id: id, input: input))
    }

    /// Ends the goal's active period. Past days keep reporting against it, so
    /// this is "stop counting from now on" rather than an erase.
    @discardableResult
    func deleteGoal(id: Int) async throws -> ActionResult<NoResponseObject> {
        try await post("goal/delete", body: ManagementIdRequest(id: id))
    }

    // MARK: - Goal overrides

    func goalOverride(id: Int) async throws -> GoalOverride? {
        try await get("goaloverride/\(id)", as: GoalOverride?.self)
    }

    /// Creates a one-day replacement for a goal's window.
    ///
    /// Unlike most endpoints, the `goaloverride/*` failures are meant for the
    /// user: the rejection reason ("A reason is required.", "An override
    /// already exists for this goal on this day.") arrives in `ResponseObject`,
    /// not `Message`.
    @discardableResult
    func createGoalOverride(_ input: GoalOverrideInput) async throws -> ActionResult<String> {
        try await post("goaloverride/create", body: GoalOverrideRequest(id: nil, input: input), expecting: String.self)
    }

    @discardableResult
    func editGoalOverride(id: Int, _ input: GoalOverrideInput) async throws -> ActionResult<String> {
        try await post("goaloverride/edit", body: GoalOverrideRequest(id: id, input: input), expecting: String.self)
    }

    @discardableResult
    func deleteGoalOverride(id: Int) async throws -> ActionResult<String> {
        try await post("goaloverride/delete", body: ManagementIdRequest(id: id), expecting: String.self)
    }
}

// MARK: - Inputs

/// Everything `goal/create` and `goal/edit` write.
///
/// Both endpoints take the whole goal, so this is the full set every time —
/// there is no partial goal update.
nonisolated struct GoalInput: Encodable, Hashable, Sendable {
    let name: String
    let code: String
    let color: String
    /// Relative weight in the day's overall percentage; must be greater than 0.
    let weight: Double
    let favorite: Bool
    /// The bucket ids whose time counts toward the goal. The server rejects the
    /// whole save if any of them belongs to another account.
    let buckets: [Int]
    let goalRanges: [GoalRange]
}

/// Everything `goaloverride/create` and `goaloverride/edit` write.
nonisolated struct GoalOverrideInput: Encodable, Hashable, Sendable {
    let timeGoalId: Int
    /// `yyyy-MM-dd` in the account timezone.
    let date: String
    let minimum: Int?
    let maximum: Int?
    /// Required, and rejected when blank — it is what the day report shows next
    /// to the goal's asterisk.
    let reason: String
}

// MARK: - Request bodies

/// Shared by every `*/delete`-shaped endpoint in this file.
private struct ManagementIdRequest: Encodable {
    let id: Int
}

/// Shared by `bucket/create` and `bucket/edit`. A nil field is omitted from
/// the JSON (synthesized `Encodable` uses `encodeIfPresent`), which the edit
/// reads as "keep it"; a create always passes all three.
private struct BucketRequest: Encodable {
    let id: Int?
    let name: String?
    let code: String?
    let color: String?
}

private struct TagRequest: Encodable {
    let id: Int?
    let name: String?
    let code: String?
    let color: String?
}

/// Flattens `GoalInput` next to the optional `id`, because the endpoints
/// destructure one flat body rather than a nested object.
private struct GoalRequest: Encodable {
    let id: Int?
    let input: GoalInput

    enum CodingKeys: String, CodingKey {
        case id, name, code, color, weight, favorite, buckets, goalRanges
    }

    func encode(to encoder: any Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encodeIfPresent(id, forKey: .id)
        try container.encode(input.name, forKey: .name)
        try container.encode(input.code, forKey: .code)
        try container.encode(input.color, forKey: .color)
        try container.encode(input.weight, forKey: .weight)
        try container.encode(input.favorite, forKey: .favorite)
        try container.encode(input.buckets, forKey: .buckets)
        try container.encode(input.goalRanges, forKey: .goalRanges)
    }
}

private struct GoalOverrideRequest: Encodable {
    let id: Int?
    let input: GoalOverrideInput

    enum CodingKeys: String, CodingKey {
        case id, timeGoalId, date, minimum, maximum, reason
    }

    /// `minimum` and `maximum` are encoded as explicit nulls rather than
    /// omitted: the endpoint reads `minimum == null ? null : Number(minimum)`,
    /// so a missing key and a null both mean "no bound" — but sending them
    /// keeps "clear the minimum" visible in a proxy log.
    func encode(to encoder: any Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encodeIfPresent(id, forKey: .id)
        try container.encode(input.timeGoalId, forKey: .timeGoalId)
        try container.encode(input.date, forKey: .date)
        try container.encode(input.minimum, forKey: .minimum)
        try container.encode(input.maximum, forKey: .maximum)
        try container.encode(input.reason, forKey: .reason)
    }
}
