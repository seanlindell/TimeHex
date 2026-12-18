//
//  EntryEdit.swift
//  TimeHex
//

import Foundation

/// What an `entry/edit` request changes: each field the user changed, with
/// the value it held when the entry was opened (#316).
///
/// A nil field is left out of the request, so the server keeps what it has
/// stored, including a change made on another device since. A field that is
/// sent carries its `expected` value, and the server refuses the whole edit
/// when the stored value no longer matches it, rather than undoing that change.
nonisolated struct EntryEdit: Equatable, Sendable {
    /// A new value and the one it replaces. `expected` is nil only when the
    /// entry had no value to expect (an entry whose bucket was erased).
    nonisolated struct Change<Value: Equatable & Sendable & Encodable>: Equatable, Sendable {
        let value: Value
        let expected: Value?
    }

    var description: Change<String>?
    var bucketId: Change<Int>?
    /// Epoch seconds. Sent together with `endTime` or not at all, like the web
    /// form: the pair is what the form checked, and one alone would be paired
    /// on the server with a stored value nobody looked at.
    var startTime: Change<Int>?
    var endTime: Change<Int>?
    /// Replaces the entry's tags outright when sent. `expected` is compared
    /// as a set, so its order doesn't matter.
    var tagIds: Change<[Int]>?

    /// Nothing changed, so there is nothing to send.
    var isEmpty: Bool {
        description == nil && bucketId == nil && startTime == nil && endTime == nil && tagIds == nil
    }
}
