//
//  APIEnvironment.swift
//  TimeHex
//

import Foundation

/// Which TimeHex server the app talks to.
///
/// Debug builds default to `.development` so a simulator run points at
/// `pnpm dev`; release builds are always `.production`.
nonisolated enum APIEnvironment: Hashable, Sendable {
    case development
    case production
    /// Escape hatch for a LAN address or a staging box, used by the debug-only
    /// server picker in Settings.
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

    /// Where the sign-in screen sends people to create an account, until
    /// in-app signup ships in iOS M6.
    var signupURL: URL {
        baseURL.appendingPathComponent("signup")
    }

    /// Bucket and tag *management* (create, edit, delete) lands in iOS M6; until
    /// then the pickers link out to the web pages that already do it.
    var bucketsURL: URL {
        baseURL.appendingPathComponent("buckets")
    }

    var tagsURL: URL {
        baseURL.appendingPathComponent("tags")
    }

    static var `default`: APIEnvironment {
        #if DEBUG
            .development
        #else
            .production
        #endif
    }
}
