//
//  CatalogFieldChangesTests.swift
//  TimeHexTests
//

import Testing
@testable import TimeHex

@Suite("CatalogFieldChanges (#316)")
struct CatalogFieldChangesTests {
    private let opened = Bucket(id: 4, name: "Deep Work", code: "DEEP", color: "#22c55e", userId: 7, deleted: false)

    @Test("only the changed fields are kept")
    func keepsChangedFields() {
        let changes = CatalogFieldChanges(name: "Focus", code: "DEEP", color: "#22c55e", opened: opened)

        #expect(changes.name == "Focus")
        #expect(changes.code == nil)
        #expect(changes.color == nil)
        #expect(!changes.isEmpty)
    }

    @Test("nothing changed is empty")
    func unchangedIsEmpty() {
        #expect(CatalogFieldChanges(name: "Deep Work", code: "DEEP", color: "#22c55e", opened: opened).isEmpty)
    }
}
