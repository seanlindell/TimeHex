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

        // An address written in any other spelling is still an address, and the
        // digits don't show where it points: `getaddrinfo` reads `134744072`
        // and `0x8080808` as 8.8.8.8. Treating either as an unqualified LAN
        // name — they contain no dot — would send a password to a public host
        // in the clear, so only a canonical dotted quad is range-checked and
        // every other numeric spelling is refused.
        if isNumericAddress(host) {
            return isPrivateIPv4(host)
        }

        if host == "localhost" || host.hasSuffix(".local") {
            return true
        }
        // An unqualified name ("nas", "timehex-box") is resolved on the local
        // network by definition.
        if !host.contains(".") {
            return true
        }

        // A qualified name that isn't `.local` is somewhere on the internet.
        return false
    }

    /// Whether every dot-separated component is a number — decimal or `0x`
    /// hex — which is what makes a host an IPv4 literal rather than a name.
    private static func isNumericAddress(_ host: String) -> Bool {
        let parts = host.split(separator: ".", omittingEmptySubsequences: false)
        guard !parts.isEmpty else { return false }

        return parts.allSatisfy { part in
            if part.hasPrefix("0x") {
                let digits = part.dropFirst(2)
                return !digits.isEmpty && digits.allSatisfy(\.isHexDigit)
            }
            return !part.isEmpty && part.allSatisfy { $0.isASCII && $0.isNumber }
        }
    }

    private static func isPrivateIPv4(_ host: String) -> Bool {
        let octets = host.split(separator: ".", omittingEmptySubsequences: false)
        guard octets.count == 4,
              // Canonical decimal only. A leading zero is octal to some
              // resolvers, which would read `010.x` as private 10.x here and
              // then connect to public 8.x — and a short form like `10.1`
              // expands to 10.0.0.1 without saying so. Both are rare enough to
              // reject outright rather than reimplement `inet_aton` and hope.
              octets.allSatisfy({ isCanonicalOctet($0) }),
              let first = Int(octets[0]), let second = Int(octets[1])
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

    /// A plain decimal 0–255 with no leading zeros, which is the only octet
    /// spelling that means the same thing to every resolver.
    private static func isCanonicalOctet(_ octet: Substring) -> Bool {
        guard !octet.isEmpty, octet.count <= 3,
              octet.allSatisfy({ $0.isASCII && $0.isNumber }),
              octet == "0" || !octet.hasPrefix("0"),
              let value = Int(octet)
        else {
            return false
        }
        return 0 ... 255 ~= value
    }

    /// Loopback (`::1`), link-local (`fe80::/10`), unique-local (`fc00::/7`),
    /// and an IPv4-mapped private address (`::ffff:192.168.1.10`) — the IPv6
    /// equivalents of the ranges above. Everything else, including a bare
    /// `2606:…`, is a public address.
    ///
    /// Judged on the parsed bytes, not the spelling. IPv6 has too many ways to
    /// write one address — `fc::1` is `00fc::1`, which is public, and
    /// `2001:db8::10.0.0.1` ends in what looks like a private IPv4 address but
    /// is not an IPv4-mapped one — and a prefix check on the text let both
    /// through as local.
    private static func isLocalIPv6(_ address: String) -> Bool {
        // A scope id ("fe80::1%en0") says nothing about reachability.
        let address = String(address.split(separator: "%", maxSplits: 1, omittingEmptySubsequences: false)[0])

        var parsed = in6_addr()
        guard inet_pton(AF_INET6, address, &parsed) == 1 else { return false }
        let bytes = withUnsafeBytes(of: &parsed) { Array($0) }

        // ::1
        if bytes[0 ..< 15].allSatisfy({ $0 == 0 }), bytes[15] == 1 {
            return true
        }
        // fc00::/7
        if bytes[0] & 0xFE == 0xFC {
            return true
        }
        // fe80::/10
        if bytes[0] == 0xFE, bytes[1] & 0xC0 == 0x80 {
            return true
        }
        // ::ffff:0:0/96 — an IPv4 host wearing IPv6 syntax, so judge it as one.
        if bytes[0 ..< 10].allSatisfy({ $0 == 0 }), bytes[10] == 0xFF, bytes[11] == 0xFF {
            return isPrivateIPv4(bytes[12 ..< 16].map(String.init).joined(separator: "."))
        }
        return false
    }

    /// Short label for a base URL — the host, with the port when there is one.
    /// This is what the sign-in screen and Settings show as "the server".
    ///
    /// The scheme is left off for HTTPS, the normal case, and spelled out for
    /// plain HTTP: the password and the device token travel unencrypted to
    /// such a server, and `192.168.1.10:3000` alone would not say so.
    static func displayName(for url: URL) -> String {
        var name = url.scheme?.lowercased() == "http" ? "http://" : ""
        name += url.host ?? url.absoluteString
        if let port = url.port {
            name += ":\(port)"
        }
        if !url.path.isEmpty {
            name += url.path
        }
        return name
    }
}
