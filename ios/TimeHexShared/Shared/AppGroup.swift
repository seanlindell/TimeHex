//
//  AppGroup.swift
//  TimeHex
//

import Foundation

/// The container the app, the widget extension, and the App Intents all read
/// and write through.
///
/// Three separate processes run TimeHex code — the app, the widget extension's
/// timeline provider, and whichever process an App Intent is dispatched to — so
/// anything they share has to live somewhere all three can reach. That is the
/// App Group for cached data and the keychain access group for the device
/// token; nothing shared may use `UserDefaults.standard`, which is per-process.
nonisolated enum AppGroup {
    static let identifier = "group.net.timehex.app"

    /// Falls back to `.standard` rather than trapping: a missing App Group
    /// entitlement should degrade to a widget with no cached data, not a crash
    /// on the app's launch path.
    static let defaults: UserDefaults = .init(suiteName: identifier) ?? .standard

    /// The keychain access group the device token is filed under, so the widget
    /// extension can read the same credential the app signed in with.
    ///
    /// The team prefix is spelled out because the `$(AppIdentifierPrefix)`
    /// substitution the entitlements file uses only exists at build time.
    static let keychainAccessGroup = "37M9PR6SUF.net.timehex.app"
}
