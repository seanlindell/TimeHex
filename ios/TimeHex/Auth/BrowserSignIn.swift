import AuthenticationServices
import CryptoKit
import Foundation

/// The verifier lives only for the duration of the system browser session.
struct BrowserSignIn {
    static let scheme = "net.timehex.app"
    let verifier = nonce()
    private let state = nonce()

    private static func nonce() -> String {
        encode(Data((0 ..< 32).map { _ in UInt8.random(in: .min ... .max) }))
    }

    private static func encode(_ bytes: Data) -> String {
        bytes.base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }

    func url(for server: URL) -> URL {
        let challenge = Self.encode(Data(SHA256.hash(data: Data(verifier.utf8))))
        return server.appending(path: "connect").appending(queryItems: [
            URLQueryItem(name: "native", value: "ios"),
            URLQueryItem(name: "challenge", value: challenge),
            URLQueryItem(name: "state", value: state),
        ])
    }

    func code(from callback: URL) throws -> String {
        let prefix = "\(Self.scheme)://connect?code="
        let suffix = "&state=\(state)"
        let address = callback.absoluteString
        guard address.hasPrefix(prefix), address.hasSuffix(suffix) else { throw URLError(.badURL) }
        let code = String(address.dropFirst(prefix.count).dropLast(suffix.count))
        guard code.wholeMatch(of: /[A-Za-z0-9_-]{43}/) != nil else { throw URLError(.badURL) }
        return code
    }
}

extension SessionStore {
    func browserSignIn(open: @escaping @MainActor (URL) async throws -> URL) async {
        let client = client
        await performSignIn {
            let attempt = BrowserSignIn()
            do {
                let callback = try await open(attempt.url(for: client.environment.baseURL))
                guard client === self.client, self.state == .signedOut else { throw CancellationError() }
                return try await client.exchangeCode(attempt.code(from: callback), verifier: attempt.verifier)
            } catch ASWebAuthenticationSessionError.canceledLogin {
                throw CancellationError()
            }
        }
    }
}
