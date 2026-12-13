//
//  ServerSelectionTests.swift
//  TimeHexTests
//

import Foundation
import Testing
@testable import TimeHex

/// #130 acceptance: a self-hoster can point a release build at their own
/// instance, the address is validated and probed first, and the choice sticks.
@Suite("Server address")
struct ServerAddressTests {
    @Test("a bare host becomes an https base URL")
    func bareHostGetsHTTPS() throws {
        let url = try ServerAddress.normalize("timehex.example.com")

        #expect(url.absoluteString == "https://timehex.example.com")
    }

    @Test("trailing slashes, case, query, and fragment are normalized away")
    func normalizesSpelling() throws {
        // Otherwise "https://Example.com/" and "https://example.com" would be
        // two different servers as far as the stored selection is concerned.
        let url = try ServerAddress.normalize("  HTTPS://Example.COM/?utm=1#top ")

        #expect(url.absoluteString == "https://example.com")
    }

    @Test("a subpath is kept, so a server mounted under one still works")
    func keepsPath() throws {
        let url = try ServerAddress.normalize("https://example.com/timehex/")

        #expect(url.absoluteString == "https://example.com/timehex")
    }

    @Test("a port is kept")
    func keepsPort() throws {
        let url = try ServerAddress.normalize("https://example.com:8443")

        #expect(url.port == 8443)
    }

    @Test("empty input is rejected")
    func rejectsEmpty() {
        #expect(throws: ServerAddress.Invalid.empty) {
            try ServerAddress.normalize("   ")
        }
    }

    @Test("a non-web scheme is rejected by name")
    func rejectsOtherSchemes() {
        #expect(throws: ServerAddress.Invalid.unsupportedScheme("ftp")) {
            try ServerAddress.normalize("ftp://example.com")
        }
    }

    @Test("garbage with no host is rejected")
    func rejectsMalformed() {
        #expect(throws: ServerAddress.Invalid.malformed) {
            try ServerAddress.normalize("https://")
        }
    }

    @Test("plain http to a public host is rejected before it can fail at ATS")
    func rejectsInsecureRemoteHost() {
        // App Transport Security would refuse the connection anyway; saying so
        // here is the difference between a clear message and a timeout.
        #expect(throws: ServerAddress.Invalid.insecureRemoteHost) {
            try ServerAddress.normalize("http://timehex.example.com")
        }
    }

    @Test(
        "plain http is allowed on the local network",
        arguments: [
            "http://localhost:3000",
            "http://192.168.1.10:3000",
            "http://10.0.0.5",
            "http://172.16.4.4",
            "http://timehex.local",
            "http://nas:3000",
        ]
    )
    func allowsLocalHTTP(_ input: String) throws {
        // NSAllowsLocalNetworking (TimeHex/Info.plist) is what makes these
        // reachable, and a LAN box is how most people self-host.
        let url = try ServerAddress.normalize(input)

        #expect(url.scheme == "http")
    }

    @Test("a public IP is not treated as local")
    func publicIPIsNotLocal() {
        #expect(!ServerAddress.isLocalNetworkHost("172.32.0.1"))
        #expect(!ServerAddress.isLocalNetworkHost("8.8.8.8"))
    }

    @Test(
        "a public IPv6 literal is not treated as local",
        arguments: [
            "http://[2606:4700:4700::1111]",
            "http://[2001:4860:4860::8888]:8443",
            "http://[::ffff:8.8.8.8]",
        ]
    )
    func rejectsPublicIPv6OverHTTP(_ input: String) {
        // `URLComponents` returns IPv6 literals still bracketed, so they carry
        // no dot — which the unqualified-hostname rule would otherwise read as
        // "a machine on the LAN", sending a password to a public host in the
        // clear.
        #expect(throws: ServerAddress.Invalid.insecureRemoteHost) {
            try ServerAddress.normalize(input)
        }
    }

    @Test(
        "loopback, link-local and unique-local IPv6 stay reachable over http",
        arguments: [
            "http://[::1]:3000",
            "http://[fe80::1]",
            "http://[fd00:1234::5]",
            "http://[::ffff:192.168.1.10]",
        ]
    )
    func allowsLocalIPv6(_ input: String) throws {
        let url = try ServerAddress.normalize(input)

        #expect(url.scheme == "http")
    }

    @Test(
        "an address written in another base is not mistaken for a LAN name",
        arguments: [
            "http://134744072",
            "http://0x8080808",
        ]
    )
    func rejectsAlternateIPv4Spellings(_ input: String) {
        // Both of these resolve to 8.8.8.8, and neither contains a dot — so the
        // unqualified-hostname rule would otherwise wave a public address
        // through as "a machine on the LAN" and send the password in clear.
        #expect(throws: ServerAddress.Invalid.insecureRemoteHost) {
            try ServerAddress.normalize(input)
        }
    }

    @Test(
        "a non-canonical dotted quad is refused rather than guessed at",
        arguments: [
            "http://010.010.010.010",
            "http://10.1",
        ]
    )
    func rejectsNonCanonicalIPv4(_ input: String) {
        // A leading zero is octal to some resolvers and decimal to others, and
        // a short form expands in a way the digits don't show. Reading either
        // as private when the connection lands somewhere else is the failure
        // that matters, so neither spelling counts as local.
        #expect(throws: ServerAddress.Invalid.insecureRemoteHost) {
            try ServerAddress.normalize(input)
        }
    }

    @Test("hostnames that merely start with a digit are still hostnames")
    func numericLookingHostnames() {
        #expect(!ServerAddress.isLocalNetworkHost("1password.com"))
        #expect(ServerAddress.isLocalNetworkHost("nas-01"))
        #expect(ServerAddress.isLocalNetworkHost("timehex.local"))
    }

    @Test("a public IPv6 host is still fine over https")
    func allowsPublicIPv6OverHTTPS() throws {
        let url = try ServerAddress.normalize("https://[2606:4700:4700::1111]:8443")

        #expect(url.port == 8443)
    }

    @Test("the display name is the host, with a port when there is one")
    func displayName() throws {
        #expect(try ServerAddress.displayName(for: #require(URL(string: "https://timehex.net"))) == "timehex.net")
        #expect(try ServerAddress.displayName(for: #require(URL(string: "http://localhost:3000"))) == "http://localhost:3000")
        #expect(try ServerAddress.displayName(for: #require(URL(string: "https://example.com/timehex"))) == "example.com/timehex")
    }
}

@Suite("Server selection")
struct ServerSelectionTests {
    @Test("nothing stored means the built-in server")
    func defaultsToBuiltIn() {
        let defaults = IsolatedDefaults()
        defer { defaults.clean() }

        let selection = ServerSelection(defaults: defaults.suite)

        #expect(selection.url == nil)
        #expect(selection.environment == .builtIn)
    }

    @Test("a chosen server survives being read back")
    func persistsSelection() throws {
        let defaults = IsolatedDefaults()
        defer { defaults.clean() }
        let url = try #require(URL(string: "https://timehex.example.com"))

        ServerSelection(defaults: defaults.suite).select(url)

        let reread = ServerSelection(defaults: defaults.suite)
        #expect(reread.url == url)
        #expect(reread.environment == .custom(url))
    }

    @Test("choosing the built-in address stores nothing")
    func selectingTheDefaultClearsInstead() throws {
        // Otherwise the app would be pinned to today's address and would miss a
        // future change of default — and "custom" would be shown for the
        // hosted service.
        let defaults = IsolatedDefaults()
        defer { defaults.clean() }
        let selection = ServerSelection(defaults: defaults.suite)
        try selection.select(#require(URL(string: "https://timehex.example.com")))

        selection.select(APIEnvironment.builtIn.baseURL)

        #expect(selection.url == nil)
        #expect(selection.environment == .builtIn)
    }

    @Test("clearing goes back to the built-in server")
    func clears() throws {
        let defaults = IsolatedDefaults()
        defer { defaults.clean() }
        let selection = ServerSelection(defaults: defaults.suite)
        try selection.select(#require(URL(string: "https://timehex.example.com")))

        selection.clear()

        #expect(selection.environment == .builtIn)
    }

    @Test("a stored value that no longer normalizes is ignored, not crashed on")
    func ignoresUnusableStoredValue() {
        let defaults = IsolatedDefaults()
        defer { defaults.clean() }
        defaults.suite.set("not a url", forKey: "timehex.serverBaseURL")

        #expect(ServerSelection(defaults: defaults.suite).environment == .builtIn)
    }

    @Test("only a chosen server counts as custom")
    func isCustom() throws {
        #expect(!APIEnvironment.builtIn.isCustom)
        #expect(try APIEnvironment.custom(#require(URL(string: "https://timehex.example.com"))).isCustom)
    }
}

@Suite("Server probe")
struct ServerProbeTests {
    @Test("a TimeHex server answers the capability check")
    func acceptsTimeHexServer() async {
        let stub = StubbedSession { _ in
            (.stub(status: 200), Fixtures.data(Fixtures.signupAvailabilityEnabled))
        }
        defer { stub.finish() }

        let outcome = await ServerProbe(session: stub.session).check(Self.address)

        #expect(outcome == .reachable(signupEnabled: true))
    }

    @Test("the probe asks the public capability endpoint and nothing else")
    func probesSignupEndpoint() async {
        let stub = StubbedSession { _ in
            (.stub(status: 200), Fixtures.data(Fixtures.signupAvailabilityDisabled))
        }
        defer { stub.finish() }

        _ = await ServerProbe(session: stub.session).check(Self.address)

        // It has to work signed out and leave nothing behind — this is the one
        // endpoint that qualifies.
        #expect(stub.requests.count == 1)
        #expect(stub.requests.first?.stubPath == "/api/auth/signup")
        #expect(stub.requests.first?.httpMethod == "GET")
    }

    @Test("something that answers but isn't TimeHex is named as such")
    func rejectsNonTimeHexServer() async {
        let stub = StubbedSession { _ in
            (.stub(status: 200), Data("<html><body>hello</body></html>".utf8))
        }
        defer { stub.finish() }

        let outcome = await ServerProbe(session: stub.session).check(Self.address)

        #expect(outcome == .notTimeHex)
    }

    @Test("a 404 means the wrong address, not a bad moment")
    func treatsNotFoundAsWrongAddress() async {
        let stub = StubbedSession { _ in
            (.stub(status: 404), Data())
        }
        defer { stub.finish() }

        let outcome = await ServerProbe(session: stub.session).check(Self.address)

        #expect(outcome == .notTimeHex)
    }

    @Test("a 5xx is a server having a bad day, so retrying is worth suggesting")
    func treatsServerErrorAsUnreachable() async {
        let stub = StubbedSession { _ in
            (.stub(status: 503), Data())
        }
        defer { stub.finish() }

        let outcome = await ServerProbe(session: stub.session).check(Self.address)

        #expect(outcome == .unreachable(.http(status: 503, body: "")))
    }

    @Test("nothing answering is reported as unreachable")
    func reportsUnreachable() async {
        let stub = StubbedSession { _ in
            throw URLError(.cannotFindHost)
        }
        defer { stub.finish() }

        let outcome = await ServerProbe(session: stub.session).check(Self.address)

        #expect(outcome == .unreachable(.transport(code: .cannotFindHost)))
        #expect(!outcome.message.isEmpty)
    }

    private static let address = URL(string: "https://timehex.example.com")!
}

// MARK: - Test seams

/// A `UserDefaults` suite of its own, so a test can't read or write the App
/// Group the running app and the other suites share.
struct IsolatedDefaults {
    let name = "timehex.tests.\(UUID().uuidString)"
    let suite: UserDefaults

    init() {
        suite = UserDefaults(suiteName: name)!
    }

    func clean() {
        suite.removePersistentDomain(forName: name)
    }
}

/// `StubURLProtocol` wired into a bare `URLSession`, for the types that build
/// their own client (`ServerProbe`) rather than taking one.
struct StubbedSession {
    let session: URLSession
    private let recorder = RequestRecorder()
    private let token: String

    init(respond: @escaping @Sendable (URLRequest) throws -> (HTTPURLResponse, Data)) {
        let recorder = recorder
        token = StubURLProtocol.register { request in
            _ = recorder.record(request)
            return try respond(request)
        }

        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [StubURLProtocol.self]
        configuration.httpAdditionalHeaders = [StubURLProtocol.tokenHeader: token]
        session = URLSession(configuration: configuration)
    }

    var requests: [URLRequest] {
        recorder.requests
    }

    func finish() {
        StubURLProtocol.unregister(token)
    }
}
