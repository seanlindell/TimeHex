//
//  DeviceTokenStore.swift
//  TimeHex
//

import Foundation
import Security

/// The credential minted by `auth/token` (or `auth/apple`).
///
/// Both halves matter: `key` is what goes in the `Authorization` header, and
/// `apiKeyId` is what `user/deleteApiKey` needs to revoke the token at
/// sign-out. Losing the id would leave an un-revocable key on the account.
nonisolated struct DeviceToken: Codable, Equatable, Sendable {
    let key: String
    let apiKeyId: Int
    /// The server that minted the key (`APIEnvironment.credentialScope`). A
    /// key is an edit credential on that server only, so a client pointed
    /// anywhere else must never attach it — see `token(for:)`. Nil in a token
    /// saved before this existed; `SessionStore.restore()` fills it in.
    var server: String?

    init(key: String, apiKeyId: Int, server: String? = nil) {
        self.key = key
        self.apiKeyId = apiKeyId
        self.server = server
    }

    /// Who the account data cached beside this token belongs to: the key's id
    /// on its server. Not secret, and unique per sign-in, so a cache written
    /// for one sign-in is never read back under another — even the same
    /// account signing out and in again (`TrackingSnapshotStore`).
    var owner: String {
        "\(server ?? "")#\(apiKeyId)"
    }

    /// Whether this token may be sent to `environment`. A token from before
    /// tokens were scoped is taken as the current server's, which it is: every
    /// server change signs out and clears it.
    func belongs(to environment: APIEnvironment) -> Bool {
        server == nil || server == environment.credentialScope
    }
}

nonisolated protocol DeviceTokenStoring: AnyObject, Sendable {
    func load() -> DeviceToken?
    func save(_ token: DeviceToken) throws
    func clear() throws
}

nonisolated extension DeviceTokenStoring {
    /// The stored token if it was minted by `environment`, else nil.
    ///
    /// What every `APIClient` reads its credential through. A client keeps
    /// its server for life, and one retained across a server change — by a
    /// view, a widget timeline, an intent — would otherwise attach whatever
    /// token is stored *now*, which belongs to the new server, and send it to
    /// the old one.
    func token(for environment: APIEnvironment) -> DeviceToken? {
        load().flatMap { $0.belongs(to: environment) ? $0 : nil }
    }
}

nonisolated enum KeychainError: Error, Equatable {
    case unexpectedStatus(OSStatus)
}

/// Keychain-backed storage for the device token.
///
/// Uses `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly` rather than
/// `WhenUnlocked` so a background refresh, a widget timeline reload, or a Live
/// Activity update can still read the token while the phone is locked.
/// `ThisDeviceOnly` keeps the long-lived edit key out of backups and device
/// transfers: a restored or migrated phone signs in again and mints its own.
///
/// The item lives in a **shared keychain access group** so the widget extension
/// and the App Intents can authenticate as the same device. Tokens saved before
/// iOS M5 are in the app's private group; `load()` migrates one across the first
/// time it sees it, so nobody gets signed out by the upgrade.
final nonisolated class KeychainDeviceTokenStore: DeviceTokenStoring {
    private let service: String
    private let account: String
    private let accessGroup: String?

    init(
        service: String = "net.timehex.app.deviceToken",
        account: String = "default",
        accessGroup: String? = AppGroup.keychainAccessGroup
    ) {
        self.service = service
        self.account = account
        self.accessGroup = accessGroup
    }

    private static let accessibility = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly

    private func baseQuery(accessGroup: String?) -> [String: Any] {
        var query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
        ]
        if let accessGroup {
            query[kSecAttrAccessGroup as String] = accessGroup
        }
        return query
    }

    private var baseQuery: [String: Any] {
        baseQuery(accessGroup: accessGroup)
    }

    func load() -> DeviceToken? {
        if let token = read(accessGroup: accessGroup) {
            return token
        }

        // Pre-M5 item, written before the access group existed. Copy it forward
        // rather than moving it: on the Simulator access groups are ignored, so
        // both queries address the *same* item and a delete would take the
        // freshly saved copy with it.
        guard accessGroup != nil, let legacy = read(accessGroup: nil) else { return nil }
        try? save(legacy)
        return legacy
    }

    private func read(accessGroup: String?) -> DeviceToken? {
        var query = baseQuery(accessGroup: accessGroup)
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne

        var item: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &item)

        guard status == errSecSuccess, let data = item as? Data else { return nil }
        return try? JSONDecoder().decode(DeviceToken.self, from: data)
    }

    func save(_ token: DeviceToken) throws {
        let data = try JSONEncoder().encode(token)

        // Update in place when an item already exists; SecItemAdd would fail
        // with errSecDuplicateItem on a second sign-in. The accessibility is
        // rewritten too, so an item first saved without `ThisDeviceOnly`
        // loses its place in backups the next time it is written.
        let updateStatus = SecItemUpdate(
            baseQuery as CFDictionary,
            [
                kSecValueData as String: data,
                kSecAttrAccessible as String: Self.accessibility,
            ] as CFDictionary
        )
        if updateStatus == errSecSuccess {
            return
        }

        guard updateStatus == errSecItemNotFound else {
            throw KeychainError.unexpectedStatus(updateStatus)
        }

        var insert = baseQuery
        insert[kSecValueData as String] = data
        insert[kSecAttrAccessible as String] = Self.accessibility

        let addStatus = SecItemAdd(insert as CFDictionary, nil)
        guard addStatus == errSecSuccess else {
            throw KeychainError.unexpectedStatus(addStatus)
        }
    }

    /// Removes the token from the shared group *and* from the pre-M5 private
    /// group, so signing out can't leave a working credential behind.
    ///
    /// Both deletes are attempted whatever the first one does, and a failure
    /// of either is reported: `load()` falls back to the private group, so a
    /// copy left there would sign the user back in at the next launch.
    func clear() throws {
        var failure: (any Error)?
        do {
            try delete(accessGroup: accessGroup)
        } catch {
            failure = error
        }
        if accessGroup != nil {
            do {
                try delete(accessGroup: nil)
            } catch {
                failure = failure ?? error
            }
        }
        if let failure {
            throw failure
        }
    }

    private func delete(accessGroup: String?) throws {
        let status = SecItemDelete(baseQuery(accessGroup: accessGroup) as CFDictionary)
        // Nothing stored is a successful outcome for "make sure it's gone".
        guard status == errSecSuccess || status == errSecItemNotFound else {
            throw KeychainError.unexpectedStatus(status)
        }
    }
}

/// Non-persistent store for tests and SwiftUI previews.
final nonisolated class InMemoryDeviceTokenStore: DeviceTokenStoring, @unchecked Sendable {
    private let lock = NSLock()
    private var token: DeviceToken?

    init(token: DeviceToken? = nil) {
        self.token = token
    }

    func load() -> DeviceToken? {
        lock.withLock { token }
    }

    func save(_ token: DeviceToken) throws {
        lock.withLock { self.token = token }
    }

    func clear() throws {
        lock.withLock { token = nil }
    }
}
