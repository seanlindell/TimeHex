import AuthenticationServices
import CryptoKit
import Foundation
import Testing
@testable import TimeHex

@MainActor
struct BrowserSignInTests {
    @Test func availability() throws {
        for (json, available) in [
            (#"{"Email":false,"Google":true}"#, false),
            (#"{"Email":false,"Google":false,"NativeConnect":true}"#, false),
            (#"{"Email":false,"Google":true,"NativeConnect":true}"#, true),
        ] {
            let providers = try JSONDecoder().decode(AuthProviders.self, from: Data(json.utf8))
            #expect(providers.canSignInWithGoogle == available)
        }
    }

    @Test func exchange() async throws {
        let store = InMemoryDeviceTokenStore()
        let recorded = RequestRecorder()
        let session = SessionStore(tokenStore: store, responder: { request, _ in
            _ = recorded.record(request)
            return (.stub(status: 200), Fixtures.data(Fixtures.deviceTokenSuccess))
        })
        session.restore()
        let code = String(repeating: "c", count: 43)
        var challenge: String?
        await session.browserSignIn { url in
            #expect(url.absoluteString.hasPrefix("https://stub.timehex.test/connect?native=ios&"))
            let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems
            challenge = items?.first { $0.name == "challenge" }?.value
            let state = try #require(items?.first { $0.name == "state" }?.value)
            return try #require(URL(string: "net.timehex.app://connect?code=\(code)&state=\(state)"))
        }
        let request = try #require(recorded.requests.first { $0.stubPath != "/api/version" })
        #expect(request.stubPath == "/api/auth/clienttoken")
        #expect(request.value(forHTTPHeaderField: "Authorization") == nil)
        let body = request.jsonBody
        #expect(body?["code"] as? String == code)
        let verifier = try #require(body?["codeVerifier"] as? String)
        let digest = Data(SHA256.hash(data: Data(verifier.utf8))).base64EncodedString()
        #expect(challenge == digest.replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "=", with: ""))
        #expect(store.load() == DeviceToken(key: "6f1c2e...-uuid", apiKeyId: 4, server: "https://stub.timehex.test"))
    }

    @Test func rejectForeignCallbacks() throws {
        let attempt = BrowserSignIn()
        let url = try attempt.url(for: #require(URL(string: "https://example.org/timehex/")))
        #expect(url.path == "/timehex/connect")
        let state = try #require(url.absoluteString.components(separatedBy: "state=").last)
        let code = String(repeating: "a", count: 43)
        for invalid in [
            "net.timehex.app://other?code=\(code)&state=\(state)",
            "net.timehex.app://connect?code=\(code)&state=wrong",
            "net.timehex.app://connect?code=\(code)&code=\(code)&state=\(state)",
        ] {
            #expect(throws: URLError.self) { try attempt.code(from: #require(URL(string: invalid))) }
        }
    }

    @Test func cancellationIsSilent() async {
        let session = SessionStore(tokenStore: InMemoryDeviceTokenStore())
        session.restore()
        await session.browserSignIn { _ in throw ASWebAuthenticationSessionError(.canceledLogin) }
        #expect(session.signInError == nil)
        #expect(!session.isSigningIn)
        #expect(session.state == .signedOut)
    }
}
