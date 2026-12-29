//
//  AppleSignIn.swift
//  TimeHex
//

import AuthenticationServices
import CryptoKit
import Foundation

/// Nonce handling for Sign in with Apple.
///
/// The ceremony uses the value twice, in two different forms, and mixing them up
/// fails verification silently:
/// 1. A random raw nonce is generated here and kept.
/// 2. Apple is handed `sha256Hex(rawNonce)` as `ASAuthorizationAppleIDRequest.nonce`;
///    it embeds that in the identity token's `nonce` claim.
/// 3. The **raw** nonce is posted to `auth/apple`, which hashes it the same way
///    and compares (see `AppleAuthService.verifyIdentityToken`).
nonisolated enum AppleSignIn {
    /// Characters Apple's own sample uses — URL-safe and unambiguous.
    private static let nonceAlphabet = Array("0123456789ABCDEFGHIJKLMNOPQRSTUVXYZabcdefghijklmnopqrstuvwxyz-._")

    static func makeRawNonce(length: Int = 32) -> String {
        var result = ""
        result.reserveCapacity(length)

        for _ in 0 ..< length {
            // SystemRandomNumberGenerator is CSPRNG-backed on Apple platforms.
            result.append(nonceAlphabet.randomElement() ?? "0")
        }
        return result
    }

    /// SHA-256 as lowercase hex — the encoding the server compares against.
    static func sha256Hex(_ input: String) -> String {
        SHA256.hash(data: Data(input.utf8))
            .map { String(format: "%02x", $0) }
            .joined()
    }

    /// Flattens Apple's `PersonNameComponents` into the single string the API
    /// takes. Nil when Apple supplied no name, which is every sign-in after the
    /// very first one for a given account.
    static func fullName(from credential: ASAuthorizationAppleIDCredential) -> String? {
        guard let components = credential.fullName else { return nil }

        let formatted = PersonNameComponentsFormatter.localizedString(from: components, style: .default)
        let trimmed = formatted.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? nil : trimmed
    }

    /// What to tell the user when the ceremony ended without a usable
    /// credential, or nil when there is nothing to say. Only a cancellation is
    /// silent: a failed, refused or unhandled request used to be swallowed as
    /// if the user had cancelled, leaving the button doing nothing.
    ///
    /// - Parameter error: nil when Apple reported success but the credential
    ///   carried no identity token.
    static func failureMessage(for error: (any Error)?) -> String? {
        if let error = error as? ASAuthorizationError, error.code == .canceled {
            return nil
        }
        return "Sign in with Apple didn't finish. Please try again."
    }

    /// Everything the server wants from a finished ceremony, or nil when Apple
    /// supplied no identity token.
    static func credential(from credential: ASAuthorizationAppleIDCredential, rawNonce: String) -> AppleCredential? {
        guard let identityToken = credential.identityToken.flatMap({ String(data: $0, encoding: .utf8) }) else { return nil }
        return AppleCredential(
            identityToken: identityToken,
            // Works once, within five minutes, so it goes out with the token.
            authorizationCode: credential.authorizationCode.flatMap { String(data: $0, encoding: .utf8) },
            rawNonce: rawNonce,
            fullName: fullName(from: credential)
        )
    }
}
