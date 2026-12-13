//
//  APIEnvironment.swift
//  TimeHex
//

import Foundation

/// Which TimeHex server the app talks to.
///
/// `default` is the one every caller should use: it reads the user's stored
/// choice (`ServerSelection`) and falls back to what this build was compiled
/// for. Debug builds fall back to `.development` so a simulator run points at
/// `pnpm dev`; release builds fall back to `timehex.net`.
nonisolated enum APIEnvironment: Hashable, Sendable {
    case development
    case production
    /// A self-hosted instance, a LAN address, or a staging box — whatever the
    /// server picker in Settings was pointed at.
    case custom(URL)

    var baseURL: URL {
        switch self {
        case .development:
            // The simulator shares the Mac's loopback, so localhost reaches
            // `pnpm dev`. A physical device needs `.custom` with the Mac's LAN IP.
            URL(string: "http://localhost:3000")!
        case .production:
            URL(string: "https://timehex.net")!
        case let .custom(url):
            url
        }
    }

    /// The identity a device token is filed under (`DeviceToken.server`): the
    /// base URL, lower-cased and without a trailing slash, so two spellings of
    /// one server are one scope.
    var credentialScope: String {
        var scope = baseURL.absoluteString.lowercased()
        while scope.hasSuffix("/") {
            scope.removeLast()
        }
        return scope
    }

    /// What this build points at when the user hasn't chosen a server.
    static var builtIn: APIEnvironment {
        #if DEBUG
            .development
        #else
            .production
        #endif
    }

    /// The active server: the stored selection when there is one, `builtIn`
    /// otherwise. Computed on every access rather than cached, so a server
    /// changed in Settings takes effect in the widget and the App Intents
    /// without waiting for their processes to be relaunched.
    static var `default`: APIEnvironment {
        ServerSelection().environment
    }

    /// Whether this is a server the user chose, as opposed to the built-in one.
    var isCustom: Bool {
        self != .builtIn
    }

    /// Host (with port, and path when the server is mounted under one) — what
    /// the sign-in screen and Settings show as "the server".
    var displayName: String {
        ServerAddress.displayName(for: baseURL)
    }

    /// One line of context under the address, so "localhost:3000" in a debug
    /// build isn't described as the hosted service.
    var summary: String {
        switch self {
        case .development:
            "The local development server debug builds start on."
        case .production:
            "The hosted TimeHex service."
        case .custom:
            "A TimeHex instance you run."
        }
    }
}
