//
//  ServerSelection.swift
//  TimeHex
//

import Foundation

/// Which server this install talks to, persisted across launches and processes.
///
/// TimeHex is self-hostable, so the address is user data, not a build constant.
/// It lives in the App Group rather than `UserDefaults.standard` because the
/// widget extension and the App Intents build their own clients — a server
/// chosen in the app has to be the one the Lock Screen talks to too.
///
/// Storing nothing is the normal case and means "whatever this build defaults
/// to", so the shipping app keeps following `timehex.net` without a migration.
nonisolated struct ServerSelection {
    private static let key = "timehex.serverBaseURL"

    private let defaults: UserDefaults

    init(defaults: UserDefaults = AppGroup.defaults) {
        self.defaults = defaults
    }

    /// The chosen base URL, or nil when this install follows the built-in default.
    var url: URL? {
        guard let stored = defaults.string(forKey: Self.key) else { return nil }
        // Normalizing on the way out as well as in keeps a hand-edited or
        // downgraded value from producing a URL the client can't build on.
        return try? ServerAddress.normalize(stored)
    }

    var environment: APIEnvironment {
        url.map(APIEnvironment.custom) ?? .builtIn
    }

    /// Persists `url`, or clears the selection when it equals the built-in
    /// default — so "back to the default" and "typed timehex.net" end up in the
    /// same state, and a future change of default address still reaches them.
    func select(_ url: URL) {
        if url == APIEnvironment.builtIn.baseURL {
            clear()
        } else {
            defaults.set(url.absoluteString, forKey: Self.key)
        }
    }

    func clear() {
        defaults.removeObject(forKey: Self.key)
    }
}
