//
//  TagEntity.swift
//  TimeHex
//

import AppIntents
import Foundation

/// A tag, as Siri and Shortcuts see it.
///
/// Separate from `Tag` for the reasons `BucketEntity` is separate from `Bucket`,
/// and app-only for the same one: an `AppEntity` has to be defined in exactly
/// one bundle (see `SiriFlowIntents.swift`).
nonisolated struct TagEntity: AppEntity, Identifiable, Hashable, Sendable {
    let id: Int
    let name: String
    let code: String

    static let typeDisplayRepresentation = TypeDisplayRepresentation(
        name: "Tag",
        numericFormat: "\(placeholder: .int) tags"
    )

    static let defaultQuery = TagEntityQuery()

    var displayRepresentation: DisplayRepresentation {
        DisplayRepresentation(title: "\(name)", subtitle: "\(code)")
    }

    init(id: Int, name: String, code: String) {
        self.id = id
        self.name = name
        self.code = code
    }

    init(_ tag: Tag) {
        self.init(id: tag.id, name: tag.name, code: tag.code)
    }
}

/// Resolves tags for the Shortcuts picker and for text passed in from another
/// action.
///
/// Unlike `BucketEntityQuery`, a failed read is thrown rather than answered with
/// what is cached. Tags are optional, so an empty answer would not stop the
/// shortcut: it would start the flow without the tags it was built with, and
/// say nothing.
nonisolated struct TagEntityQuery: EntityQuery, EntityStringQuery, Sendable {
    /// Called with ids the user picked earlier. A tag deleted since then is
    /// dropped, and the flow starts with the ones that are left.
    func entities(for identifiers: [Int]) async throws -> [TagEntity] {
        let wanted = Set(identifiers)
        return try await allTags().filter { wanted.contains($0.id) }
    }

    func entities(matching string: String) async throws -> [TagEntity] {
        try await allTags().filter {
            $0.name.localizedCaseInsensitiveContains(string) || $0.code.localizedCaseInsensitiveContains(string)
        }
    }

    func suggestedEntities() async throws -> [TagEntity] {
        try await allTags()
    }

    private func allTags() async throws -> [TagEntity] {
        try await Self.tags(client: FlowIntentSupport.client())
    }

    /// The account's tags by name, with the client passed in so it can be tested.
    static func tags(
        client: APIClient,
        snapshots: TrackingSnapshotStore = TrackingSnapshotStore()
    ) async throws -> [TagEntity] {
        try await FlowIntentSupport.speakable(store: snapshots) { try await client.tags() }
            .sorted { $0.name.localizedCaseInsensitiveCompare($1.name) == .orderedAscending }
            .map(TagEntity.init)
    }
}
