//
//  SessionStore+Apple.swift
//  TimeHex
//

import Foundation

/// Sign in with Apple, which is the same `performSignIn` path as email and
/// password — only the request differs.
extension SessionStore {
    func signInWithApple(_ credential: AppleCredential) async {
        await performAppleSignIn(credential, isSignup: false)
    }

    func signUpWithApple(_ credential: AppleCredential) async {
        await performAppleSignIn(credential, isSignup: true)
    }

    private func performAppleSignIn(_ credential: AppleCredential, isSignup: Bool) async {
        await performSignIn(checkSignupAvailabilityOnFailure: isSignup) {
            try await self.client.signInWithApple(
                credential,
                timezone: TimeZone.current.identifier,
                deviceName: DeviceName.current
            )
        }
    }
}
