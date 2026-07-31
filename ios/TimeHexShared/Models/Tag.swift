//
//  Tag.swift
//  TimeHex
//

import Foundation

/// Mirrors `shared/types/service/Tag.ts` (`GET /api/tag/all`, `GET /api/tag/[id]`).
nonisolated struct Tag: Decodable, Identifiable, Hashable, Sendable {
    let id: Int
    let name: String
    let code: String
    let color: String
    let userId: Int

    enum CodingKeys: String, CodingKey {
        case id = "Id"
        case name = "Name"
        case code = "Code"
        case color = "Color"
        case userId = "UserId"
    }
}

/// A tag as attached to an entry — the trimmed shape embedded in `EntryView`,
/// with no `UserId`. Mirrors `shared/types/view/EntryTagView.ts`.
nonisolated struct EntryTag: Decodable, Identifiable, Hashable, Sendable {
    let id: Int
    let name: String
    let code: String
    let color: String

    enum CodingKeys: String, CodingKey {
        case id = "Id"
        case name = "Name"
        case code = "Code"
        case color = "Color"
    }
}
