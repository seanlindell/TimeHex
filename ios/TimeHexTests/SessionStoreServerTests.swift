//
//  SessionStoreServerTests.swift
//  TimeHexTests
//

import Foundation
import Testing
@testable import TimeHex

/// #130 acceptance: pointing the app at another TimeHex instance signs out of
/// the one being left, persists the choice, and re-points every later request.
@Suite("Session store: choosing a server")
@MainActor
struct SessionStoreServerTests {
    @Test("switching servers revokes the old token and signs out")
    func changingServerSignsOut() async {
        let defaults = IsolatedDefaults()
        defer { defaults.clean() }
        let store = InMemoryDeviceTokenStore(token: DeviceToken(key: "old-server-key", apiKeyId: 4))
        let revoked = RequestRecorder()
        let session = SessionStore(
            tokenStore: store,
            serverSelection: ServerSelection(defaults: defaults.suite),
            responder: { request, _ in
                if request.stubPath == "/api/user/deleteApiKey" {
                    _ = revoked.record(request)
                }
                return (.stub(status: 200), Fixtures.data(Fixtures.signupAvailabilityEnabled))
            }
        )
        session.restore()
        #expect(session.state == .signedIn)

        await session.changeServer(to: .custom(Self.otherServer))

        // The token belongs to the server being left, so it has to be revoked
        // there — after the switch there is no client that could.
        #expect(revoked.requests.count == 1)
        #expect(store.load() == nil)
        #expect(session.state == .signedOut)
    }

    @Test("switching servers persists the choice and re-points the client")
    func changingServerRepointsTheClient() async {
        let defaults = IsolatedDefaults()
        defer { defaults.clean() }
        let requests = RequestRecorder()
        let session = SessionStore(
            tokenStore: InMemoryDeviceTokenStore(),
            serverSelection: ServerSelection(defaults: defaults.suite),
            responder: { request, _ in
                _ = requests.record(request)
                return (.stub(status: 200), Fixtures.data(Fixtures.signupAvailabilityEnabled))
            }
        )
        session.restore()

        await session.changeServer(to: .custom(Self.otherServer))

        #expect(session.environment == .custom(Self.otherServer))
        #expect(ServerSelection(defaults: defaults.suite).url == Self.otherServer)
        // The widget and the App Intents read the same selection, so the
        // persisted value is what points them at the new server too.
        #expect(requests.requests.last?.url?.host == Self.otherServer.host)
    }

    @Test("the new server's signup availability replaces the old one's")
    func changingServerRechecksSignupAvailability() async {
        let defaults = IsolatedDefaults()
        defer { defaults.clean() }
        let session = SessionStore(
            tokenStore: InMemoryDeviceTokenStore(),
            serverSelection: ServerSelection(defaults: defaults.suite),
            responder: { _, _ in
                (.stub(status: 200), Fixtures.data(Fixtures.signupAvailabilityDisabled))
            }
        )
        session.restore()

        await session.changeServer(to: .custom(Self.otherServer))

        #expect(session.signupAvailability == .disabled)
    }

    @Test("going back to the built-in server clears the stored selection")
    func changingBackToTheDefaultClearsTheSelection() async {
        let defaults = IsolatedDefaults()
        defer { defaults.clean() }
        let selection = ServerSelection(defaults: defaults.suite)
        let session = SessionStore(
            tokenStore: InMemoryDeviceTokenStore(),
            serverSelection: selection,
            responder: { _, _ in
                (.stub(status: 200), Fixtures.data(Fixtures.signupAvailabilityEnabled))
            }
        )
        session.restore()
        await session.changeServer(to: .custom(Self.otherServer))

        await session.changeServer(to: .builtIn)

        #expect(session.environment == .builtIn)
        #expect(selection.url == nil)
    }

    @Test("re-choosing the server already in use doesn't sign anyone out")
    func changingToTheSameServerIsANoOp() async {
        let defaults = IsolatedDefaults()
        defer { defaults.clean() }
        let store = InMemoryDeviceTokenStore(token: DeviceToken(key: "still-valid", apiKeyId: 4))
        let session = SessionStore(
            tokenStore: store,
            serverSelection: ServerSelection(defaults: defaults.suite)
        )
        session.restore()

        await session.changeServer(to: session.environment)

        #expect(session.state == .signedIn)
        #expect(store.load() != nil)
    }

    @Test("the token is revoked on the server being left, not the one arrived at")
    func revokesOnTheOldServer() async {
        let defaults = IsolatedDefaults()
        defer { defaults.clean() }
        let store = InMemoryDeviceTokenStore(token: DeviceToken(key: "old-server-key", apiKeyId: 4))
        let hosts = RequestRecorder()
        let session = SessionStore(
            tokenStore: store,
            serverSelection: ServerSelection(defaults: defaults.suite),
            responder: { request, _ in
                if request.stubPath == "/api/user/deleteApiKey" {
                    _ = hosts.record(request)
                }
                return (.stub(status: 200), Fixtures.data(Fixtures.signupAvailabilityEnabled))
            }
        )
        session.restore()

        await session.changeServer(to: .custom(Self.otherServer))

        // Re-pointing the client before revoking would hand the *new* server an
        // api key id that means something else entirely on it.
        #expect(hosts.requests.first?.url?.host == "stub.timehex.test")
    }

    @Test("the sign-in screen is never published while the client is still the old one")
    func repointsBeforePublishingSignedOut() async {
        let defaults = IsolatedDefaults()
        defer { defaults.clean() }
        let store = InMemoryDeviceTokenStore(token: DeviceToken(key: "old-server-key", apiKeyId: 4))
        let session = SessionStore(
            tokenStore: store,
            serverSelection: ServerSelection(defaults: defaults.suite),
            responder: { _, _ in
                (.stub(status: 200), Fixtures.data(Fixtures.signupAvailabilityEnabled))
            }
        )
        session.restore()

        await session.changeServer(to: .custom(Self.otherServer))

        // `state`, `environment` and the stored selection have to agree by the
        // time anyone can observe them: `RootView` puts an interactive
        // SignInView on screen the moment state becomes `.signedOut`, and a
        // sign-in from there must reach the new server. `changeServer` keeps
        // them consistent by doing the whole swap without an intervening
        // suspension point — this test pins the outcome, not the timing.
        #expect(session.state == .signedOut)
        #expect(session.environment == .custom(Self.otherServer))
        #expect(ServerSelection(defaults: defaults.suite).url == Self.otherServer)
        #expect(store.load() == nil)
    }

    @Test("a sign-in that lands after a switch does not sign you in")
    func lateSignInAgainstTheOldServerIsDiscarded() async throws {
        let defaults = IsolatedDefaults()
        defer { defaults.clean() }
        let store = InMemoryDeviceTokenStore()
        let session = SessionStore(
            tokenStore: store,
            serverSelection: ServerSelection(defaults: defaults.suite),
            responder: { _, _ in
                (.stub(status: 200), Fixtures.data(Fixtures.signupAvailabilityEnabled))
            }
        )
        session.restore()
        let minted = try JSONDecoder().decode(
            ActionResult<NewApiKey>.self,
            from: Fixtures.data(Fixtures.deviceTokenSuccess)
        )

        // Switching *from inside the request* is what a slow sign-in over a
        // changing server looks like, and unlike racing two tasks it lands in
        // the same order every run.
        await session.performSignIn {
            await session.changeServer(to: .custom(Self.otherServer))
            return minted
        }

        // The key came from the server that was left, so it is not this
        // session's credential and must not be stored or acted on.
        #expect(store.load() == nil)
        #expect(session.state == .signedOut)
        #expect(session.environment == .custom(Self.otherServer))
    }

    @Test("a 401 from the previous server doesn't sign you out of the new one")
    func lateUnauthorizedFromTheOldServerIsIgnored() async {
        let defaults = IsolatedDefaults()
        defer { defaults.clean() }
        let store = InMemoryDeviceTokenStore(token: DeviceToken(key: "old", apiKeyId: 4))
        let session = SessionStore(
            tokenStore: store,
            serverSelection: ServerSelection(defaults: defaults.suite),
            responder: { request, _ in
                // Everything the *old* client asks for after the switch is dead.
                request.stubPath == "/api/bucket/all"
                    ? (.stub(status: 401), Data())
                    : (.stub(status: 200), Fixtures.data(Fixtures.signupAvailabilityEnabled))
            }
        )
        session.restore()
        let oldClient = session.client

        await session.changeServer(to: .custom(Self.otherServer))
        // The new server has since issued its own token.
        try? store.save(DeviceToken(key: "new-server-token", apiKeyId: 9))

        _ = try? await oldClient.buckets()

        // Acting on that 401 would drop a credential the old server never saw.
        #expect(store.load()?.key == "new-server-token")
        #expect(session.state != .signedOut || store.load() != nil)
    }

    private static let otherServer = URL(string: "https://self.timehex.test")!
}
