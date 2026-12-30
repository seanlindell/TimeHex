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
///
/// Both identifiers are read from the bundle rather than hardcoded, because
/// they also appear in the entitlements files and the two spellings have to
/// agree: `Config/TimeHex.xcconfig` is the single source, and it reaches the
/// entitlements as a build-setting substitution and this file as an
/// `INFOPLIST_KEY_` entry in the generated Info.plist. A fork that changes its
/// bundle-ID prefix therefore changes both together.
nonisolated enum AppGroup {
    static let identifier = bundleValue(
        forKey: "TimeHexAppGroupIdentifier",
        default: "group.net.timehex.app"
    )

    // Falls back to `.standard` rather than trapping: a missing App Group
    // entitlement should degrade to a widget with no cached data, not a crash
    // on the app's launch path.
    //
    // The watch app is one process on a device of its own, with nothing to
    // share a container with, so it has no App Group.
    #if os(watchOS)
        static let defaults: UserDefaults = .standard
    #else
        static let defaults: UserDefaults = .init(suiteName: identifier) ?? .standard
    #endif

    /// The keychain access group the device token is filed under, so the widget
    /// extension can read the same credential the app signed in with.
    ///
    /// The team prefix is spelled out because the `$(AppIdentifierPrefix)`
    /// substitution the entitlements file uses only exists at build time.
    static let keychainAccessGroup = bundleValue(
        forKey: "TimeHexKeychainAccessGroup",
        default: "37M9PR6SUF.net.timehex.app"
    )

    /// Reads a non-empty string from the main bundle's Info.plist.
    ///
    /// The default keeps the shipping identifiers working if the key is ever
    /// dropped from the build settings — a wrong group id would sign every user
    /// out and blank every widget, which is far worse than an unnoticed
    /// mis-edit of the xcconfig.
    private static func bundleValue(forKey key: String, default fallback: String) -> String {
        guard
            let value = Bundle.main.object(forInfoDictionaryKey: key) as? String,
            !value.trimmingCharacters(in: .whitespaces).isEmpty
        else {
            return fallback
        }
        return value
    }
}
