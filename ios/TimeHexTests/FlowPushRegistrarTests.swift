//
//  FlowPushRegistrarTests.swift
//  TimeHexTests
//

import Foundation
import Testing
@testable import TimeHex

/// What the server is told about this device's push tokens, and when.
/// ActivityKit hands out no tokens in a test host, so the tests supply them.
@Suite("Live activity push registration")
struct FlowPushRegistrarTests {
    private static let pushes = #"{"Google":false,"Apple":false,"Email":false,"ApplePush":true}"#
    private static let doesNotPush = #"{"Google":false,"Apple":false,"Email":false,"ApplePush":false}"#
    /// A server from before the feature.
    private static let saysNothing = #"{"Google":false,"Apple":false,"Email":false}"#

    private let now = Date(timeIntervalSince1970: 1_782_000_000)
    private let both = FlowPushRegistrar.Tokens(start: "aa", update: "bb")

    /// A registrar with its own storage and a stubbed server.
    private struct Harness {
        let defaults = IsolatedDefaults()
        let owner = Owner()
        let api: StubbedAPI
        let store: FlowPushRegistrationStore
        let registrar: FlowPushRegistrar

        init(providers: String, refusing: @escaping @Sendable (URLRequest) -> Bool = { _ in false }) {
            api = StubbedAPI(deviceToken: "key") { request, _ in
                if refusing(request) {
                    return (.stub(status: 500), Data())
                }
                let isProviders = request.stubPath == "/api/auth/providers"
                return (.stub(status: 200), Fixtures.data(isProviders ? providers : Fixtures.actionResultNull))
            }
            store = FlowPushRegistrationStore(defaults: defaults.suite, currentOwner: { [owner] in owner.name })
            registrar = FlowPushRegistrar(store: store)
        }

        /// What was sent, as "path kind token".
        var sent: [String] {
            api.requests.map { request in
                let body = request.sentBody
                return [request.stubPath.replacingOccurrences(of: "/api/", with: ""), body["kind"], body["token"]]
                    .compactMap(\.self)
                    .joined(separator: " ")
            }
        }

        func finish() {
            api.finish()
            defaults.clean()
        }
    }

    /// Who is signed in, which a test can change while a request is under way.
    private final class Owner: @unchecked Sendable {
        private let lock = NSLock()
        private var value: String? = "me"

        var name: String? {
            get { lock.withLock { value } }
            set { lock.withLock { value = newValue } }
        }
    }

    @Test("A server that pushes is given both tokens, once")
    func registersBothOnce() async {
        let harness = Harness(providers: Self.pushes)
        defer { harness.finish() }

        let first = await harness.registrar.register(both, for: "me", with: harness.api.client, asOf: now)
        let second = await harness.registrar.register(both, for: "me", with: harness.api.client, asOf: now)

        #expect(first)
        #expect(!second)
        #expect(harness.api.requestCount == 3)
        #expect(harness.store.load()?.startToken == "aa")
        #expect(harness.store.covers(Data([0xBB])))
        #expect(!harness.store.covers(Data([0xCC])))
        #expect(!harness.store.covers(nil))
    }

    @Test("A server that doesn't push, or is too old to say, is sent no token", arguments: [doesNotPush, saysNothing])
    func sendsNothingWhereThereIsNoPush(providers: String) async {
        let harness = Harness(providers: providers)
        defer { harness.finish() }

        for _ in 1 ... 2 {
            let isNew = await harness.registrar.register(both, for: "me", with: harness.api.client, asOf: now)
            #expect(!isNew)
        }

        #expect(harness.sent == ["auth/providers"])
        #expect(!harness.store.covers(Data([0xBB])))
    }

    @Test("The token of an activity that has ended is taken back")
    func endedActivity() async {
        let harness = Harness(providers: Self.pushes)
        defer { harness.finish() }
        _ = await harness.registrar.register(both, for: "me", with: harness.api.client, asOf: now)

        let isNew = await harness.registrar.register(
            .init(start: "aa", update: nil), for: "me", with: harness.api.client, asOf: now
        )

        #expect(!isNew)
        #expect(harness.sent.last == "user/deletepushtoken bb")
        #expect(harness.api.requestCount == 4)
        #expect(harness.store.load()?.updateToken == nil)
    }

    @Test("A token the server couldn't be told to forget is taken back next time, however late")
    func retriesADeletion() async {
        let isDown = Owner()
        let harness = Harness(providers: Self.pushes) {
            $0.stubPath == "/api/user/deletepushtoken" && isDown.name != nil
        }
        defer { harness.finish() }
        _ = await harness.registrar.register(both, for: "me", with: harness.api.client, asOf: now)

        _ = await harness.registrar.register(.init(), for: "me", with: harness.api.client, asOf: now)
        #expect(harness.store.load()?.startToken == "aa")
        #expect(harness.store.load()?.updateToken == "bb")

        isDown.name = nil
        let later = now.addingTimeInterval(FlowPushRegistration.lifetime)
        _ = await harness.registrar.register(.init(), for: "me", with: harness.api.client, asOf: later)
        #expect(Array(harness.sent.suffix(2)) == ["user/deletepushtoken aa", "user/deletepushtoken bb"])
        #expect(harness.store.load()?.startToken == nil)
        #expect(harness.store.load()?.updateToken == nil)
    }

    @Test("The next activity's token replaces the last one's")
    func renewedActivity() async {
        let harness = Harness(providers: Self.pushes)
        defer { harness.finish() }
        _ = await harness.registrar.register(both, for: "me", with: harness.api.client, asOf: now)

        let isNew = await harness.registrar.register(
            .init(start: "aa", update: "cc"), for: "me", with: harness.api.client, asOf: now
        )

        #expect(isNew)
        #expect(harness.sent.last == "user/pushtoken live_activity_update cc")
        #expect(harness.api.requestCount == 4)
    }

    @Test("A token the server didn't take is sent again next time")
    func retriesAFailure() async {
        let isDown = Owner()
        let harness = Harness(providers: Self.pushes) { $0.stubPath == "/api/user/pushtoken" && isDown.name != nil }
        defer { harness.finish() }

        let first = await harness.registrar.register(both, for: "me", with: harness.api.client, asOf: now)
        #expect(!first)
        #expect(!harness.store.covers(Data([0xBB])))

        isDown.name = nil
        let second = await harness.registrar.register(both, for: "me", with: harness.api.client, asOf: now)
        #expect(second)
        #expect(harness.store.covers(Data([0xBB])))
    }

    /// The server drops a token Apple refused, and an owner may set push up, or
    /// take it down, while the app stays signed in.
    @Test("After a few hours the server is asked again and given both tokens again")
    func registrationExpires() async {
        let harness = Harness(providers: Self.pushes)
        defer { harness.finish() }
        _ = await harness.registrar.register(both, for: "me", with: harness.api.client, asOf: now)

        let later = now.addingTimeInterval(FlowPushRegistration.lifetime)
        let isNew = await harness.registrar.register(both, for: "me", with: harness.api.client, asOf: later)

        #expect(!isNew)
        #expect(harness.api.requestCount == 6)
    }

    @Test("Another sign-in starts from nothing")
    func anotherOwner() async {
        let harness = Harness(providers: Self.pushes)
        defer { harness.finish() }
        _ = await harness.registrar.register(both, for: "me", with: harness.api.client, asOf: now)

        harness.owner.name = "you"
        #expect(!harness.store.covers(Data([0xBB])))
        let isNew = await harness.registrar.register(both, for: "you", with: harness.api.client, asOf: now)

        #expect(isNew)
        #expect(harness.api.requestCount == 6)
        #expect(harness.store.load()?.owner == "you")
    }

    @Test("A sign-out during a registration is not undone by it")
    func signedOutMeanwhile() async {
        let harness = Harness(providers: Self.pushes)
        defer { harness.finish() }
        harness.owner.name = nil
        harness.store.markSignedOut()

        let isNew = await harness.registrar.register(both, for: "me", with: harness.api.client, asOf: now)

        #expect(!isNew)
        #expect(harness.store.load() == FlowPushRegistration())
    }
}

private extension URLRequest {
    /// The body's string values. The stream can be read only once, and the
    /// stub leaves it alone.
    var sentBody: [String: String] {
        (jsonBody ?? [:]).compactMapValues { $0 as? String }
    }
}
