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
}

nonisolated protocol DeviceTokenStoring: AnyObject, Sendable {
    func load() -> DeviceToken?
    func save(_ token: DeviceToken) throws
    func clear() throws
}

nonisolated enum KeychainError: Error, Equatable {
    case unexpectedStatus(OSStatus)
}

/// Keychain-backed storage for the device token.
///
/// Uses `kSecAttrAccessibleAfterFirstUnlock` rather than `WhenUnlocked` so a
/// background refresh (and, later, Live Activity updates) can still read the
/// token while the phone is locked.
final nonisolated class KeychainDeviceTokenStore: DeviceTokenStoring {
    private let service: String
    private let account: String

    init(service: String = "net.timehex.app.deviceToken", account: String = "default") {
        self.service = service
        self.account = account
    }

    private var baseQuery: [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
        ]
    }

    func load() -> DeviceToken? {
        var query = baseQuery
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
        // with errSecDuplicateItem on a second sign-in.
        let updateStatus = SecItemUpdate(
            baseQuery as CFDictionary,
            [kSecValueData as String: data] as CFDictionary
        )
        if updateStatus == errSecSuccess {
            return
        }

        guard updateStatus == errSecItemNotFound else {
            throw KeychainError.unexpectedStatus(updateStatus)
        }

        var insert = baseQuery
        insert[kSecValueData as String] = data
        insert[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock

        let addStatus = SecItemAdd(insert as CFDictionary, nil)
        guard addStatus == errSecSuccess else {
            throw KeychainError.unexpectedStatus(addStatus)
        }
    }

    func clear() throws {
        let status = SecItemDelete(baseQuery as CFDictionary)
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
