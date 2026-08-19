//
//  SessionStore+Apple.swift
//  TimeHex
//

import Foundation

/// Sign in with Apple, which is the same `performSignIn` path as email and
/// password — only the request differs.
extension SessionStore {
    /// Completes Sign in with Apple. `rawNonce` is the *unhashed* nonce — the
    /// server hashes it itself to compare against the identity token's claim,
    /// while Apple was given the SHA-256 of the same value.
    func signInWithApple(identityToken: String, rawNonce: String, fullName: String?) async {
        await performAppleSignIn(
            identityToken: identityToken,
            rawNonce: rawNonce,
            fullName: fullName,
            isSignup: false
        )
    }

    func signUpWithApple(identityToken: String, rawNonce: String, fullName: String?) async {
        await performAppleSignIn(
            identityToken: identityToken,
            rawNonce: rawNonce,
            fullName: fullName,
            isSignup: true
        )
    }

    private func performAppleSignIn(
        identityToken: String,
        rawNonce: String,
        fullName: String?,
        isSignup: Bool
    ) async {
        await performSignIn(checkSignupAvailabilityOnFailure: isSignup) {
            try await self.client.signInWithApple(
                identityToken: identityToken,
                nonce: rawNonce,
                fullName: fullName,
                timezone: TimeZone.current.identifier,
                deviceName: DeviceName.current
            )
        }
    }
}
