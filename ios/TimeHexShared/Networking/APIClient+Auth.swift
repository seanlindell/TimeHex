//
//  APIClient+Auth.swift
//  TimeHex
//

import Foundation

extension APIClient {
    /// Whether the server currently accepts self-serve account creation.
    func signupAvailability() async throws -> SignupAvailability {
        try await get("auth/signup", authenticated: false)
    }

    /// Which optional integrations the server has configured — here, whether
    /// it can send email at all.
    func authProviders() async throws -> AuthProviders {
        try await get("auth/providers", authenticated: false)
    }

    /// Creates an email/password account and returns its long-lived device
    /// token. Supplying `deviceName` selects the native, CAPTCHA-free path.
    func signUp(
        username: String,
        email: String,
        password: String,
        timezone: String,
        deviceName: String
    ) async throws -> ActionResult<NewApiKey> {
        try await post(
            "auth/signup",
            body: SignupRequest(
                username: username,
                email: email,
                password: password,
                retypePassword: password,
                timezone: timezone,
                deviceName: deviceName
            ),
            authenticated: false,
            expecting: NewApiKey.self
        )
    }

    /// Exchanges credentials for a long-lived device token.
    func createDeviceToken(email: String, password: String, deviceName: String) async throws -> ActionResult<NewApiKey> {
        try await post(
            "auth/token",
            body: DeviceTokenRequest(email: email, password: password, deviceName: deviceName),
            authenticated: false,
            expecting: NewApiKey.self
        )
    }

    /// Exchanges a verified Apple identity token for a device token.
    func signInWithApple(
        _ credential: AppleCredential,
        timezone: String,
        deviceName: String
    ) async throws -> ActionResult<NewApiKey> {
        try await post(
            "auth/apple",
            body: AppleSignInRequest(
                identityToken: credential.identityToken,
                authorizationCode: credential.authorizationCode,
                nonce: credential.rawNonce,
                fullName: credential.fullName,
                timezone: timezone,
                deviceName: deviceName
            ),
            // Sent with a token, this route links Apple to the signed-in
            // account instead of signing in.
            authenticated: false,
            expecting: NewApiKey.self
        )
    }

    /// Revokes a device token by its id. Used at sign-out.
    func deleteApiKey(id: Int) async throws -> ActionResult<NoResponseObject> {
        try await post("user/deleteApiKey", body: DeviceTokenIdRequest(id: id))
    }

    /// Gives the server a token to push timer changes to this device with. It
    /// belongs to the calling device token and is forgotten along with it.
    func registerPushToken(_ token: String, kind: PushTokenKind) async throws -> ActionResult<NoResponseObject> {
        try await post("user/pushtoken", body: PushTokenRequest(kind: kind, token: token))
    }

    func deletePushToken(_ token: String) async throws -> ActionResult<NoResponseObject> {
        try await post("user/deletepushtoken", body: ["token": token])
    }

    func apiKeys() async throws -> [ApiKey] {
        try await get("user/apikeys")
    }

    /// Sends a fresh verification email to the authenticated account.
    func startEmailVerification() async throws -> ActionResult<String> {
        try await post("email/startVerification", expecting: String.self)
    }

    /// Consumes the token carried by the email's `/verifyemail` universal link.
    func completeEmailVerification(token: String) async throws -> ActionResult<NoResponseObject> {
        try await get(
            "email/completeVerification",
            query: [URLQueryItem(name: "token", value: token)],
            retryPolicy: RetryPolicy.none,
            authenticated: false
        )
    }

    /// How the signed-in account can sign in, which decides what proof
    /// `deleteAccount` wants.
    func loginMethods() async throws -> LoginMethods {
        try await get("auth/methods")
    }

    /// Emails the code that confirms deleting an account with no password.
    /// `ResponseObject` says why nothing was sent, in words for the user.
    func startAccountDeletion() async throws -> ActionResult<String> {
        try await post("email/startAccountDeletion", expecting: String.self)
    }

    /// Permanently deletes the account, everything in it and all of its device
    /// tokens. `ResponseObject` is in words for the user: why it was refused, or
    /// what a finished deletion leaves for them to do in their Apple Account.
    func deleteAccount(_ proof: AccountDeletionProof) async throws -> ActionResult<String> {
        try await post("user/deleteAccount", body: proof, expecting: String.self)
    }
}

/// What Sign in with Apple hands the app, in the form the server takes it.
nonisolated struct AppleCredential: Equatable, Sendable {
    let identityToken: String
    /// Lets the server revoke the authorization when the account is deleted.
    /// Signing in works without it.
    var authorizationCode: String?
    /// *Unhashed*: the server hashes it itself to compare against the identity
    /// token's claim, while Apple was given the SHA-256 of the same value.
    let rawNonce: String
    var fullName: String?
}

/// `GET /api/auth/methods`, as far as the app cares.
nonisolated struct LoginMethods: Decodable, Equatable, Sendable {
    let password: Bool

    enum CodingKeys: String, CodingKey {
        case password = "Password"
    }
}

/// What confirms an account deletion: the password, or for an account that has
/// none (Sign in with Apple, Google) a code sent to its email address.
nonisolated enum AccountDeletionProof: Encodable, Equatable, Sendable {
    case password(String)
    case emailedCode(String)

    private enum CodingKeys: String, CodingKey {
        case password
        case token
    }

    func encode(to encoder: any Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        switch self {
        case let .password(password): try container.encode(password, forKey: .password)
        case let .emailedCode(code): try container.encode(code, forKey: .token)
        }
    }
}

/// `GET /api/auth/providers`, as far as the app cares.
nonisolated struct AuthProviders: Decodable, Equatable, Sendable {
    /// Whether the server can send email: verification, password reset.
    let email: Bool
    /// Whether the server pushes timer changes to this app. A server older than
    /// the feature doesn't say, and doesn't.
    let applePush: Bool

    enum CodingKeys: String, CodingKey {
        case email = "Email"
        case applePush = "ApplePush"
    }

    init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        email = try container.decode(Bool.self, forKey: .email)
        applePush = try container.decodeIfPresent(Bool.self, forKey: .applePush) ?? false
    }
}

/// What a push token does, by the server's name for it.
nonisolated enum PushTokenKind: String, Encodable, Sendable {
    /// Starts a Live Activity.
    case start = "live_activity_start"
    /// Updates and ends the one that is showing.
    case update = "live_activity_update"
}

private struct PushTokenRequest: Encodable {
    let platform = "ios"
    let kind: PushTokenKind
    let token: String
}

private struct DeviceTokenRequest: Encodable {
    let email: String
    let password: String
    let deviceName: String
}

private struct SignupRequest: Encodable {
    let username: String
    let email: String
    let password: String
    let retypePassword: String
    let timezone: String
    let deviceName: String
}

private struct AppleSignInRequest: Encodable {
    let identityToken: String
    let authorizationCode: String?
    let nonce: String
    let fullName: String?
    let timezone: String
    let deviceName: String
}

private struct DeviceTokenIdRequest: Encodable {
    let id: Int
}
