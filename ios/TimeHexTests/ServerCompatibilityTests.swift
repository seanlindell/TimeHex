//
//  ServerCompatibilityTests.swift
//  TimeHexTests
//

import Foundation
import Testing
@testable import TimeHex

@Suite("Server compatibility")
struct ServerCompatibilityTests {
    @Test("both numbers have to fit")
    func mismatches() {
        let builtFor = AppAPIVersion.builtFor

        #expect(ServerAPIVersion(version: AppAPIVersion.oldestServer, minimumClient: 1).mismatch == nil)
        #expect(ServerAPIVersion(version: builtFor + 10, minimumClient: builtFor).mismatch == nil)
        #expect(ServerAPIVersion(version: 99, minimumClient: builtFor + 1).mismatch == .appTooOld)
        #expect(ServerAPIVersion.beforeVersioning.mismatch == .serverTooOld(version: 0))
    }

    @Test("the picker refuses a server from before versioning, naming what it needs")
    func probeRefusesOldServer() async throws {
        let stub = StubbedSession { request in
            request.stubPath == "/api/version"
                ? (.stub(status: 404), Data())
                : (.stub(status: 200), Fixtures.data(Fixtures.signupAvailabilityEnabled))
        }
        defer { stub.finish() }

        let url = try #require(URL(string: "https://timehex.example.com"))
        let outcome = await ServerProbe(session: stub.session).check(url)

        #expect(outcome == .incompatible(.serverTooOld(version: 0), server: "timehex.example.com"))
        #expect(outcome.message.contains("API version \(AppAPIVersion.oldestServer) or later"))
    }
}

@Suite("Session store: server version")
@MainActor
struct SessionStoreVersionTests {
    @Test("a server too old is named before any credentials are sent")
    func blocksSignIn() async {
        let requests = RequestRecorder()
        let session = Self.session { request in
            _ = requests.record(request)
            return request.stubPath == "/api/version"
                ? (.stub(status: 404), Data())
                : (.stub(status: 200), Fixtures.data(Fixtures.signupAvailabilityEnabled))
        }

        await session.signIn(email: "person@example.com", password: "correct horse")

        #expect(session.versionMismatch == .serverTooOld(version: 0))
        #expect(!requests.requests.contains { $0.stubPath == "/api/auth/token" })
        #expect(requests.requests.first?.value(forHTTPHeaderField: "Authorization") == nil)
    }

    @Test("a proxy's 404 while TimeHex restarts is not an old server")
    func ignoresProxy404() async {
        let session = Self.session { _ in (.stub(status: 404), Data("404 page not found".utf8)) }

        await session.checkServerVersion()

        #expect(session.versionMismatch == nil)
    }

    @Test("a failed read neither blocks nor unblocks")
    func failedReadChangesNothing() async {
        let tooNew = Self.version(99, minimum: AppAPIVersion.builtFor + 1)
        let answers = AnswerQueue([nil, tooNew, nil, Self.version(AppAPIVersion.builtFor, minimum: 1)])
        let session = Self.session(token: DeviceToken(key: "live", apiKeyId: 8)) { _ in
            guard let body = answers.next() else { throw URLError(.notConnectedToInternet) }
            return (.stub(status: 200), Data(body.utf8))
        }

        await session.checkServerVersion()
        #expect(session.versionMismatch == nil)
        await session.checkServerVersion()
        #expect(session.versionMismatch == .appTooOld)
        await session.checkServerVersion()
        #expect(session.versionMismatch == .appTooOld)
        await session.checkServerVersion()
        #expect(session.versionMismatch == nil)
        // Being locked out for a while signs nobody out.
        #expect(session.state == .signedIn)
    }

    @Test("an answer asked for earlier never replaces one asked for later")
    func overlappingReads() {
        var reads = ServerVersionReads()
        let (first, second) = (reads.start(), reads.start())

        reads.finish(second, with: .beforeVersioning)
        reads.finish(first, with: ServerAPIVersion(version: 5, minimumClient: 1))

        #expect(reads.latest == .beforeVersioning)
    }

    @Test("another server starts without the old one's mismatch")
    func changingServerForgetsTheVersion() async throws {
        let session = Self.session { request in
            request.stubPath == "/api/version"
                ? (.stub(status: 200), Data(Self.version(99, minimum: AppAPIVersion.builtFor + 1).utf8))
                : (.stub(status: 200), Fixtures.data(Fixtures.signupAvailabilityEnabled))
        }
        await session.checkServerVersion()
        #expect(session.versionMismatch == .appTooOld)

        try await session.changeServer(to: .custom(#require(URL(string: "https://self.timehex.test"))))

        #expect(session.versionMismatch == nil)
    }

    private nonisolated static func version(_ version: Int, minimum: Int) -> String {
        #"{"ApiVersion":\#(version),"MinimumClientApiVersion":\#(minimum)}"#
    }

    private static func session(
        token: DeviceToken? = nil,
        respond: @escaping @Sendable (URLRequest) throws -> (HTTPURLResponse, Data)
    ) -> SessionStore {
        let session = SessionStore(
            tokenStore: InMemoryDeviceTokenStore(token: token),
            serverSelection: ServerSelection(defaults: IsolatedDefaults().suite),
            responder: { request, _ in try respond(request) }
        )
        session.restore()
        return session
    }
}

/// Answers handed out in order; nil means the request fails.
private final class AnswerQueue: @unchecked Sendable {
    private let lock = NSLock()
    private var answers: [String?]

    init(_ answers: [String?]) {
        self.answers = answers
    }

    func next() -> String? {
        lock.withLock { answers.isEmpty ? nil : answers.removeFirst() }
    }
}
