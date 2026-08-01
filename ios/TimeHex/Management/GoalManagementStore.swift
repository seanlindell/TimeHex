//
//  GoalManagementStore.swift
//  TimeHex
//

import Foundation
import Observation

/// The goal and goal-override lifecycle.
///
/// It holds the bucket lists as well as the goals, because a goal is mostly a
/// selection of buckets and the editor needs both — including the *deleted*
/// ones, since a goal may still point at a bucket that was soft-deleted and
/// dropping it silently on save would change what the goal measures.
@MainActor
@Observable
final class GoalManagementStore: CatalogMutating {
    /// Goals with an open period — the ones that count today.
    private(set) var goals: [Goal] = []
    private(set) var activeBuckets: [Bucket] = []
    private(set) var deletedBuckets: [Bucket] = []

    private(set) var hasLoaded = false
    private(set) var loadError: APIError?

    // Settable because `CatalogMutating.perform` writes them.
    var isMutating = false
    var actionError: String?

    let catalog: CatalogRevision
    let connectivity: any ConnectivityReporting

    private let client: APIClient

    init(client: APIClient, connectivity: any ConnectivityReporting, catalog: CatalogRevision) {
        self.client = client
        self.connectivity = connectivity
        self.catalog = catalog
    }

    var isOffline: Bool {
        !connectivity.isOnline || loadError?.isOffline == true
    }

    var canEdit: Bool {
        !isOffline && !isMutating
    }

    /// Every bucket a goal can name, deleted ones last so the picker leads with
    /// what is actually startable.
    var selectableBuckets: [Bucket] {
        activeBuckets + deletedBuckets
    }

    func bucket(id: Int) -> Bucket? {
        selectableBuckets.first { $0.id == id }
    }

    // MARK: - Loading

    func load() async {
        do {
            async let goalsRequest = client.goals()
            async let activeRequest = client.buckets()
            async let deletedRequest = client.deletedBuckets()

            (goals, activeBuckets, deletedBuckets) = try await (goalsRequest, activeRequest, deletedRequest)

            loadError = nil
            hasLoaded = true
        } catch let error as APIError {
            loadError = error
        } catch {
            loadError = .transport(code: .unknown)
        }
    }

    /// One goal's editable state: its fields and its ranges, from two endpoints.
    ///
    /// Returns nil when the goal is gone — which is a live possibility, because
    /// saving a goal on another client replaces it with a new id.
    func draft(forGoal goalId: Int) async throws -> GoalDraft? {
        async let goalRequest = client.goal(id: goalId)
        async let rangesRequest = client.goalRanges(goalId: goalId)

        guard let goal = try await goalRequest else { return nil }
        return try await GoalDraft(goal: goal, ranges: rangesRequest)
    }

    // MARK: - Goal actions

    @discardableResult
    func create(_ draft: GoalDraft) async -> Bool {
        await perform(fallback: "Couldn't create the goal.") {
            try await self.client.createGoal(draft.input).outcome
        }
    }

    /// Saves a goal. The server ends the current version and writes a new row,
    /// so the goal comes back from `load()` with a **different id** — nothing
    /// may hold on to the old one.
    @discardableResult
    func update(id: Int, to draft: GoalDraft) async -> Bool {
        await perform(fallback: "Couldn't save the goal.") {
            try await self.client.editGoal(id: id, draft.input).outcome
        }
    }

    /// Ends the goal's active period. Past days keep reporting against it.
    @discardableResult
    func delete(id: Int) async -> Bool {
        await perform(fallback: "Couldn't delete the goal.") {
            try await self.client.deleteGoal(id: id).outcome
        }
    }

    // MARK: - Override actions

    func override(id: Int) async throws -> GoalOverride? {
        try await client.goalOverride(id: id)
    }

    /// A goal's name, looked up on the server when the list doesn't have it.
    ///
    /// An override outlives the goal *version* it was attached to — editing a
    /// goal writes a new row — so an override made a week ago routinely points
    /// at an id `goal/all` no longer lists.
    func goalName(id: Int) async -> String? {
        if let known = goals.first(where: { $0.id == id }) {
            return known.name
        }
        return try? await client.goal(id: id)?.name
    }

    @discardableResult
    func createOverride(_ input: GoalOverrideInput) async -> Bool {
        await perform(fallback: "Couldn't create the override.") {
            try await self.client.createGoalOverride(input).userFacingOutcome
        }
    }

    @discardableResult
    func updateOverride(id: Int, to input: GoalOverrideInput) async -> Bool {
        await perform(fallback: "Couldn't save the override.") {
            try await self.client.editGoalOverride(id: id, input).userFacingOutcome
        }
    }

    @discardableResult
    func deleteOverride(id: Int) async -> Bool {
        await perform(fallback: "Couldn't delete the override.") {
            try await self.client.deleteGoalOverride(id: id).userFacingOutcome
        }
    }
}
