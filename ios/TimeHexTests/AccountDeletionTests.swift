//
//  AccountDeletionTests.swift
//  TimeHexTests
//

import Foundation
import Testing
@testable import TimeHex

/// Deleting the account from Settings, which App Review requires of an app that
/// can create one (guideline 5.1.1(v)).
@Suite("Account deletion")
@MainActor
struct AccountDeletionTests {
    private static let token = DeviceToken(key: "device-key", apiKeyId: 4, server: "https://stub.timehex.test")

    /// A signed-in session whose server answers each path from `answers`.
    private func signedIn(
        recorder: RequestRecorder = RequestRecorder(),
        answers: [String: String]
    ) -> (SessionStore, InMemoryDeviceTokenStore) {
        let tokens = InMemoryDeviceTokenStore(token: Self.token)
        let session = SessionStore(tokenStore: tokens, responder: { request, _ in
            _ = recorder.record(request)
            guard let answer = answers[request.stubPath] else { return (.stub(status: 404), Data()) }
            return (.stub(status: 200), Fixtures.data(answer))
        })
        session.restore()
        return (session, tokens)
    }

    @Test("an account with a password is deleted with it, and the session ends")
    func deletesWithPassword() async throws {
        let recorder = RequestRecorder()
        let (session, tokens) = signedIn(recorder: recorder, answers: [
            "/api/auth/methods": Fixtures.loginMethodsPassword,
            "/api/user/deleteAccount": Fixtures.accountDeleted,
        ])
        let store = AccountDeletionStore(session: session)

        await store.load()
        #expect(store.confirmation == .password)
        await store.delete(confirmedBy: " hunter22 ")

        let request = try #require(recorder.requests.last)
        #expect(request.stubPath == "/api/user/deleteAccount")
        #expect(request.value(forHTTPHeaderField: "Authorization") == "device-key")
        // Untouched: the spaces may be part of the password.
        #expect(request.jsonBody as? [String: String] == ["password": " hunter22 "])
        #expect(session.state == .signedOut)
        #expect(tokens.load() == nil)
        #expect(store.error == nil)
        #expect(session.verificationNotice == nil)
        // The key died with the account, so there is nothing to revoke.
        #expect(!recorder.requests.contains { $0.stubPath == "/api/user/deleteApiKey" })
    }

    @Test("what is left to do in the Apple Account is shown on the sign-in screen, until the next sign-in")
    func appleAccessRemains() async {
        let (session, _) = signedIn(answers: [
            "/api/user/deleteAccount": Fixtures.accountDeletedAppleAccessRemains,
            "/api/auth/token": Fixtures.deviceTokenSuccess,
        ])

        #expect(await session.deleteAccount(confirmedBy: .password("hunter22")) == nil)

        #expect(session.state == .signedOut)
        #expect(session.verificationNotice == "Remove TimeHex from your Apple Account.")

        await session.signIn(email: "someone@example.com", password: "hunter22")
        #expect(session.state == .signedIn)
        #expect(session.verificationNotice == nil)
    }

    @Test("an account without a password is deleted with an emailed code")
    func deletesWithEmailedCode() async throws {
        let recorder = RequestRecorder()
        let (session, _) = signedIn(recorder: recorder, answers: [
            "/api/auth/methods": Fixtures.loginMethodsAppleOnly,
            "/api/auth/providers": Fixtures.authProvidersWithEmail,
            "/api/email/startAccountDeletion": Fixtures.accountDeletionCodeSent,
            "/api/user/deleteAccount": Fixtures.accountDeleted,
        ])
        let store = AccountDeletionStore(session: session)

        await store.load()
        #expect(store.confirmation == .emailedCode)
        await store.sendCode()
        #expect(store.hasSentCode)
        await store.delete(confirmedBy: " the-code\n")

        #expect(try #require(recorder.requests.last).jsonBody as? [String: String] == ["token": "the-code"])
        #expect(session.state == .signedOut)
    }

    @Test("without a password or an email provider there is nothing to offer")
    func unavailableWithoutEmail() async {
        let (session, _) = signedIn(answers: [
            "/api/auth/methods": Fixtures.loginMethodsAppleOnly,
            "/api/auth/providers": Fixtures.authProvidersWithoutEmail,
        ])
        let store = AccountDeletionStore(session: session)

        await store.load()

        #expect(store.confirmation == .unavailable)
        #expect(store.proof(from: "anything") == nil)
    }

    @Test("a refusal shows the server's own words and keeps the session")
    func refusalKeepsSession() async {
        let (session, tokens) = signedIn(answers: [
            "/api/auth/methods": Fixtures.loginMethodsPassword,
            "/api/user/deleteAccount": Fixtures.accountDeletionWrongPassword,
        ])
        let store = AccountDeletionStore(session: session)

        await store.load()
        await store.delete(confirmedBy: "wrong")

        #expect(store.error == "The password you entered is incorrect.")
        #expect(!store.isDeleting)
        #expect(session.state == .signedIn)
        #expect(tokens.load() == Self.token)
    }

    @Test("a code that could not be sent says why")
    func codeNotSent() async {
        let (session, _) = signedIn(answers: [
            "/api/auth/methods": Fixtures.loginMethodsAppleOnly,
            "/api/auth/providers": Fixtures.authProvidersWithEmail,
            "/api/email/startAccountDeletion": Fixtures.accountDeletionCodeRateLimited,
        ])
        let store = AccountDeletionStore(session: session)

        await store.load()
        await store.sendCode()

        #expect(!store.hasSentCode)
        #expect(store.error == "Too many requests. Please wait a while before trying again.")
    }

    @Test("a failed load can be tried again")
    func failedLoad() async {
        let (session, _) = signedIn(answers: [:])
        let store = AccountDeletionStore(session: session)

        await store.load()

        #expect(store.confirmation == .failed("TimeHex ran into a problem. Please try again."))
        #expect(session.state == .signedIn)
    }

    @Test("a second try after a lost response finds the account gone and signs out")
    func retryAfterLostResponse() async {
        let tokens = InMemoryDeviceTokenStore(token: Self.token)
        let attempts = RequestRecorder()
        let session = SessionStore(tokenStore: tokens, responder: { request, _ in
            if attempts.record(request) == 0 {
                throw URLError(.networkConnectionLost)
            }
            return (.stub(status: 401), Data())
        })
        session.restore()

        #expect(await session.deleteAccount(confirmedBy: .password("hunter22")) == "Couldn't reach TimeHex. Please try again.")
        #expect(session.state == .signedIn)

        #expect(await session.deleteAccount(confirmedBy: .password("hunter22")) == nil)
        #expect(session.state == .signedOut)
        #expect(tokens.load() == nil)
    }

    @Test("a sign-in that took over while the account was being deleted is kept")
    func keepsNewerSession() async {
        let tokens = InMemoryDeviceTokenStore(token: Self.token)
        let newer = DeviceToken(key: "another-account", apiKeyId: 9, server: "https://stub.timehex.test")
        let session = SessionStore(tokenStore: tokens, responder: { _, _ in
            try tokens.save(newer)
            return (.stub(status: 200), Fixtures.data(Fixtures.accountDeleted))
        })
        session.restore()

        #expect(await session.deleteAccount(confirmedBy: .password("hunter22")) == nil)

        #expect(tokens.load() == newer)
        #expect(session.state == .signedIn)
    }
}

/// What App Store Connect reads out of an uploaded build. Both are easy to lose
/// to a target-membership change, and nothing else would notice until an upload.
@Suite("App Store metadata")
struct AppStoreMetadataTests {
    @Test("the app and the widget extension each carry the privacy manifest", arguments: ["", "PlugIns/TimeHexWidgets.appex"])
    func privacyManifest(bundlePath: String) throws {
        let url = Bundle.main.bundleURL.appendingPathComponent(bundlePath).appendingPathComponent("PrivacyInfo.xcprivacy")
        let manifest = try #require(
            PropertyListSerialization.propertyList(from: Data(contentsOf: url), format: nil) as? [String: Any]
        )
        let accessed = try #require(manifest["NSPrivacyAccessedAPITypes"] as? [[String: Any]])

        #expect(manifest["NSPrivacyTracking"] as? Bool == false)
        #expect(accessed.map { $0["NSPrivacyAccessedAPIType"] as? String } == ["NSPrivacyAccessedAPICategoryUserDefaults"])
        #expect(accessed.first?["NSPrivacyAccessedAPITypeReasons"] as? [String] == ["CA92.1", "1C8F.1"])
    }

    @Test("export compliance is answered in the app")
    func exportCompliance() {
        #expect(Bundle.main.object(forInfoDictionaryKey: "ITSAppUsesNonExemptEncryption") as? Bool == false)
    }
}
