//
//  WatchSessionTests.swift
//  TimeHexTests
//

import Foundation
import Testing
@testable import TimeHex

/// An iPhone that gives the answers it was handed, one per question.
@MainActor
private final class StubPhone: WatchPhone {
    struct Unreachable: Error {}

    var replies: [WatchLink.Reply]
    private(set) var questions = 0
    /// Runs while the watch waits, with the number of the question.
    var whileAsked: (Int) async -> Void = { _ in }

    init(_ replies: [WatchLink.Reply] = []) {
        self.replies = replies
    }

    func requestCredentials() async throws -> WatchLink.Reply {
        questions += 1
        await whileAsked(questions)
        guard !replies.isEmpty else { throw Unreachable() }
        return replies.removeFirst()
    }
}

@MainActor
@Suite("Watch sign-in")
struct WatchSessionTests {
    private let server = URL(string: "https://time.example.com/Hex")!
    private let tokenStore = InMemoryDeviceTokenStore()
    private let defaults: UserDefaults

    init() {
        let name = "timehex.tests.\(UUID().uuidString)"
        defaults = UserDefaults(suiteName: name)!
    }

    private func credentials(_ id: Int) -> WatchLink.Credentials {
        let environment = APIEnvironment.custom(server)
        return WatchLink.Credentials(
            token: DeviceToken(key: "key-\(id)", apiKeyId: id, server: environment.credentialScope),
            serverURL: server
        )
    }

    private func reply(_ id: Int?, at seconds: Double) -> WatchLink.Reply {
        WatchLink.Reply(credentials: id.map(credentials), sentAt: Date(timeIntervalSince1970: seconds))
    }

    private func signIn(_ id: Int?, at seconds: Double) -> WatchLink.SignIn {
        WatchLink.SignIn(owner: id.map { credentials($0).token.owner }, sentAt: Date(timeIntervalSince1970: seconds))
    }

    private func makeSession(_ phone: StubPhone, urlSession: URLSession = .shared) -> WatchSession {
        let session = WatchSession(tokenStore: tokenStore, defaults: defaults, urlSession: urlSession)
        session.connect(to: phone)
        return session
    }

    @Test("messages survive the trip through a property list")
    func wireFormat() {
        for reply in [reply(1, at: 100), reply(nil, at: 100)] {
            #expect(PropertyListSerialization.propertyList(reply.message, isValidFor: .binary))
            #expect(WatchLink.Reply(message: reply.message) == reply)
        }
        for signIn in [signIn(1, at: 100), signIn(nil, at: 100)] {
            #expect(PropertyListSerialization.propertyList(signIn.context, isValidFor: .binary))
            #expect(WatchLink.SignIn(context: signIn.context) == signIn)
        }
        #expect(WatchLink.Request(message: WatchLink.Request.credentials.message) == .credentials)
        #expect(WatchLink.SignIn(context: [:]) == nil)
        #expect(WatchLink.Reply(message: [:]) == nil)
        #expect(WatchLink.Reply(message: ["sentAt": 1.0, "credentials": Data("?".utf8)]) == nil)
    }

    @Test("the context the system keeps on disk never holds the key")
    func contextIsNotSecret() {
        #expect(!String(describing: signIn(1, at: 100).context).contains("key-1"))
    }

    @Test("a new watch signs in with the iPhone's token and server, and stays signed in")
    func signsInThroughPhone() async {
        let phone = StubPhone([reply(1, at: 100)])
        let session = makeSession(phone)
        #expect(session.state == .connecting)

        await session.askPhoneIfNeeded()

        #expect(session.state == .signedIn(owner: credentials(1).token.owner))
        #expect(session.client?.environment.baseURL == server)
        #expect(tokenStore.load()?.key == "key-1")

        let relaunched = makeSession(StubPhone())
        #expect(relaunched.state == .signedIn(owner: credentials(1).token.owner))
        #expect(relaunched.client?.environment.baseURL == server)
        await relaunched.askPhoneIfNeeded()
        #expect(relaunched.state == .signedIn(owner: credentials(1).token.owner))
    }

    @Test("an iPhone out of reach and one that is signed out are told apart")
    func signedOutReasons() async {
        let phone = StubPhone()
        let session = makeSession(phone)

        await session.askPhoneIfNeeded()
        #expect(session.state == .signedOut(.phoneUnreachable))

        phone.replies = [reply(nil, at: 100)]
        await session.tryAgain()
        #expect(session.state == .signedOut(.phoneSignedOut))
    }

    @Test("signing out on the iPhone signs the watch out")
    func followsSignOut() async {
        let session = makeSession(StubPhone([reply(1, at: 100)]))
        await session.askPhoneIfNeeded()
        #expect(session.state == .signedIn(owner: credentials(1).token.owner))
        BucketRecents(defaults: defaults).record(5)

        await session.phoneSignInChanged(signIn(nil, at: 200))

        #expect(session.state == .signedOut(.phoneSignedOut))
        #expect(session.client == nil)
        #expect(tokenStore.load() == nil)
        #expect(BucketRecents(defaults: defaults).ids.isEmpty)
    }

    @Test("another sign-in on the iPhone replaces the watch's")
    func followsAccountChange() async {
        let phone = StubPhone([reply(1, at: 100), reply(2, at: 201)])
        let session = makeSession(phone)
        await session.askPhoneIfNeeded()

        await session.phoneSignInChanged(signIn(1, at: 150))
        #expect(phone.questions == 1)

        await session.phoneSignInChanged(signIn(2, at: 200))
        #expect(session.state == .signedIn(owner: credentials(2).token.owner))
        #expect(tokenStore.load()?.key == "key-2")
    }

    @Test("an old account isn't kept when the iPhone can't hand over the new one")
    func accountChangeOutOfReach() async {
        let session = makeSession(StubPhone([reply(1, at: 100)]))
        await session.askPhoneIfNeeded()
        #expect(session.state == .signedIn(owner: credentials(1).token.owner))

        await session.phoneSignInChanged(signIn(2, at: 200))

        #expect(session.state == .signedOut(.phoneUnreachable))
        #expect(tokenStore.load() == nil)
    }

    @Test("an announcement older than the token changes nothing")
    func ignoresOldAnnouncement() async {
        let session = makeSession(StubPhone([reply(2, at: 200)]))
        await session.askPhoneIfNeeded()

        await session.phoneSignInChanged(signIn(1, at: 100))
        await session.phoneSignInChanged(signIn(nil, at: 150))

        #expect(session.state == .signedIn(owner: credentials(2).token.owner))
    }

    @Test("answers overtaken by newer sign-ins are asked for again, however many there are")
    func overtakenAnswers() async {
        let phone = StubPhone([reply(1, at: 100), reply(2, at: 200), reply(3, at: 300)])
        let session = makeSession(phone)
        phone.whileAsked = { [weak session] question in
            switch question {
            case 1: await session?.phoneSignInChanged(signIn(2, at: 150))
            case 2: await session?.phoneSignInChanged(signIn(3, at: 250))
            default: break
            }
        }

        await session.askPhoneIfNeeded()

        #expect(phone.questions == 3)
        #expect(session.state == .signedIn(owner: credentials(3).token.owner))
        #expect(tokenStore.load()?.key == "key-3")
    }

    @Test("an iPhone whose clock was set back can still sign the watch in")
    func clockSetBack() async {
        let phone = StubPhone([reply(1, at: 50)])
        let session = makeSession(phone)
        await session.phoneSignInChanged(signIn(nil, at: 100))

        await session.askPhoneIfNeeded()

        #expect(phone.questions == 1)
        #expect(session.state == .signedIn(owner: credentials(1).token.owner))
    }

    @Test("a refused token is dropped, and not taken again from the iPhone without being asked")
    func rejectedToken() async throws {
        let stub = StubURLProtocol.register { _ in
            (.stub(status: 401), Fixtures.data(Fixtures.unauthorizedError))
        }
        defer { StubURLProtocol.unregister(stub) }
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [StubURLProtocol.self]
        configuration.httpAdditionalHeaders = [StubURLProtocol.tokenHeader: stub]
        let phone = StubPhone([reply(1, at: 100), reply(1, at: 101)])
        let session = makeSession(phone, urlSession: URLSession(configuration: configuration))
        await session.askPhoneIfNeeded()
        let client = try #require(session.client)

        await #expect(throws: APIError.unauthorized) { try await client.currentFlow() }

        #expect(phone.questions == 2)
        #expect(session.state == .signedOut(.tokenRejected))
        #expect(tokenStore.load() == nil)

        // Signed in again on the iPhone, which has a new token now.
        phone.replies = [reply(3, at: 300)]
        await session.phoneSignInChanged(signIn(3, at: 299))
        #expect(session.state == .signedIn(owner: credentials(3).token.owner))
    }

    @Test("the iPhone hands out its token only for the server it is on")
    func phoneCredentials() throws {
        let environment = APIEnvironment.custom(server)
        #expect(WatchLink.Credentials(tokenStore: tokenStore, environment: environment) == nil)

        try tokenStore.save(credentials(1).token)
        #expect(WatchLink.Credentials(tokenStore: tokenStore, environment: environment) == credentials(1))
        #expect(WatchLink.Credentials(tokenStore: tokenStore, environment: .production) == nil)
    }
}
