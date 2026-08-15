//
//  ServerAddress.swift
//  TimeHex
//

import Foundation

/// Turns what someone types into a base URL the `APIClient` can build on.
///
/// Self-hosters type addresses, not URLs: `timehex.example.com`,
/// `192.168.1.10:3000`, a pasted `https://…/` with a trailing slash. All three
/// have to arrive at the same normalized value, because it is compared against
/// the stored selection and shown back to the user.
nonisolated enum ServerAddress {
    nonisolated enum Invalid: Error, Equatable, Sendable {
        case empty
        /// Something that isn't a URL at all, or has no host to connect to.
        case malformed
        /// A scheme other than http/https — `ftp://`, `timehex://`, `mailto:`.
        case unsupportedScheme(String)
        /// Plain HTTP to a host App Transport Security will refuse to reach.
        /// Local addresses are allowed (see `NSAllowsLocalNetworking`).
        case insecureRemoteHost

        var message: String {
            switch self {
            case .empty:
                "Enter a server address."
            case .malformed:
                "That doesn't look like a server address."
            case let .unsupportedScheme(scheme):
                "TimeHex can't use \(scheme):// addresses. Use https://."
            case .insecureRemoteHost:
                "iOS only allows plain http:// on a local network. Use https:// for a server on the internet."
            }
        }
    }

    /// - Returns: the normalized base URL — scheme and host lower-cased, no
    ///   trailing slash, no query or fragment. A path is preserved, so a server
    ///   mounted at `https://example.com/timehex` works.
    /// - Throws: `ServerAddress.Invalid`, whose `message` is user-facing.
    static func normalize(_ input: String) throws -> URL {
        let trimmed = input.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { throw Invalid.empty }

        // Bare hosts are the common case ("timehex.net"), and URLComponents
        // reads one as a *path*, so assume the scheme people actually want.
        let withScheme = trimmed.contains("://") ? trimmed : "https://\(trimmed)"

        guard
            var components = URLComponents(string: withScheme),
            let scheme = components.scheme?.lowercased(),
            let host = components.host?.lowercased(),
            !host.isEmpty,
            !host.contains(" ")
        else {
            throw Invalid.malformed
        }

        guard scheme == "https" || scheme == "http" else {
            throw Invalid.unsupportedScheme(scheme)
        }
        if scheme == "http", !isLocalNetworkHost(host) {
            throw Invalid.insecureRemoteHost
        }

        components.scheme = scheme
        components.host = host
        components.query = nil
        components.fragment = nil
        components.user = nil
        components.password = nil
        // `appendingPathComponent` in `APIClient` would otherwise produce a
        // double slash, and two spellings of one server compare as different.
        while components.path.hasSuffix("/") {
            components.path.removeLast()
        }

        guard let url = components.url else { throw Invalid.malformed }
        return url
    }

    /// Whether App Transport Security's local-networking exception covers this
    /// host, i.e. whether plain HTTP can reach it at all.
    ///
    /// Mirrors what `NSAllowsLocalNetworking` permits: loopback, `.local`,
    /// unqualified names, and the private IPv4 and IPv6 ranges. Anything else
    /// has to be HTTPS, because the alternative is posting a password and a
    /// long-lived device token over the open internet in the clear.
    static func isLocalNetworkHost(_ host: String) -> Bool {
        let host = host.lowercased()

        // `URLComponents` hands IPv6 literals back still wrapped in brackets,
        // and an address is not a hostname: without this, every IPv6 literal
        // falls through to the "no dot, so it's unqualified" rule below and a
        // public address is mistaken for a machine on the LAN.
        if host.hasPrefix("["), host.hasSuffix("]") {
            return isLocalIPv6(String(host.dropFirst().dropLast()))
        }
        if host.contains(":") {
            return isLocalIPv6(host)
        }

        if host == "localhost" || host.hasSuffix(".local") {
            return true
        }
        // An unqualified name ("nas", "timehex-box") is resolved on the local
        // network by definition.
        if !host.contains(".") {
            return true
        }

        return isPrivateIPv4(host)
    }

    private static func isPrivateIPv4(_ host: String) -> Bool {
        let octets = host.split(separator: ".", omittingEmptySubsequences: false)
        guard octets.count == 4, let first = Int(octets[0]), let second = Int(octets[1]),
              octets.allSatisfy({ Int($0).map { 0 ... 255 ~= $0 } == true })
        else {
            return false
        }

        switch first {
        case 10, 127:
            return true
        case 172:
            return 16 ... 31 ~= second
        case 192:
            return second == 168
        case 169:
            return second == 254
        default:
            return false
        }
    }

    /// Loopback (`::1`), link-local (`fe80::/10`), and unique-local
    /// (`fc00::/7`) — the IPv6 equivalents of the ranges above. Everything
    /// else, including a bare `2606:…`, is a public address.
    private static func isLocalIPv6(_ address: String) -> Bool {
        // A scope id ("fe80::1%en0") says nothing about reachability.
        let address = String(address.split(separator: "%", maxSplits: 1)[0])

        if address == "::1" {
            return true
        }
        // An IPv4-mapped address (`::ffff:192.168.1.10`) is an IPv4 host
        // wearing IPv6 syntax, so judge it as one.
        if address.contains("."), let mapped = address.split(separator: ":").last {
            return isPrivateIPv4(String(mapped))
        }

        let prefix = address.prefix(4)
        // fc00::/7 — the first two hex digits are the whole test.
        if prefix.hasPrefix("fc") || prefix.hasPrefix("fd") {
            return true
        }
        // fe80::/10 — "fe" plus a third nibble of 8 through b.
        if prefix.hasPrefix("fe"), let third = prefix.dropFirst(2).first {
            return "89ab".contains(third)
        }
        return false
    }

    /// Short label for a base URL — the host, with the port when there is one.
    /// This is what the sign-in screen and Settings show as "the server".
    static func displayName(for url: URL) -> String {
        var name = url.host ?? url.absoluteString
        if let port = url.port {
            name += ":\(port)"
        }
        if !url.path.isEmpty {
            name += url.path
        }
        return name
    }
}
