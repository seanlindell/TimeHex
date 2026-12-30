//
//  LegalURLsTests.swift
//  TimeHexTests
//

import Foundation
import Testing
@testable import TimeHex

@Suite("Legal URLs")
struct LegalURLsTests {
    @Test("point at timehex.net in app view, independent of the selected server")
    func hostedAppViewURLs() throws {
        #expect(LegalURLs.privacyPolicy.absoluteString == "https://timehex.net/privacy?app=1")
        #expect(LegalURLs.termsOfService.absoluteString == "https://timehex.net/terms?app=1")

        // Even when a custom server is stored, the legal links stay on timehex.net.
        let suite = "LegalURLsTests.\(UUID().uuidString)"
        let defaults = try #require(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }

        let customServer = try #require(URL(string: "https://selfhosted.example.com"))
        let selection = ServerSelection(defaults: defaults)
        selection.select(customServer)
        #expect(selection.environment == .custom(customServer))
        #expect(LegalURLs.privacyPolicy.host() == "timehex.net")
        #expect(LegalURLs.termsOfService.host() == "timehex.net")
    }
}
