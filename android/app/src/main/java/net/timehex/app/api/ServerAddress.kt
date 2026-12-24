package net.timehex.app.api

import java.net.Inet4Address
import java.net.Inet6Address
import java.net.InetAddress
import java.net.URI
import java.net.URISyntaxException

/**
 * Turns what someone types into a base URL the client can build on.
 * Self-hosters type addresses, not URLs — `timehex.example.com`,
 * `192.168.1.10:3000`, a pasted `https://…/` — and all of them have to arrive
 * at one normalized value.
 */
object ServerAddress {
    sealed class Invalid(override val message: String) : Exception(message) {
        data object Empty : Invalid("Enter a server address.")
        data object Malformed : Invalid("That doesn't look like a server address.")
        data class UnsupportedScheme(val scheme: String) :
            Invalid("TimeHex can't use $scheme:// addresses. Use https://.")

        /** Plain HTTP to a public host. */
        data object InsecureRemoteHost :
            Invalid("Plain http:// is only allowed on a local network. Use https:// for a server on the internet.")
    }

    /**
     * @return the normalized base URL: scheme and host lower-cased, no trailing
     *   slash, no query or fragment. A path is kept, so a server mounted under
     *   one works.
     * @throws Invalid whose message is user-facing.
     */
    fun normalize(input: String): String {
        val trimmed = input.trim()
        if (trimmed.isEmpty()) throw Invalid.Empty

        val withScheme = if (trimmed.contains("://")) trimmed else "https://$trimmed"
        val uri = try {
            URI(withScheme)
        } catch (_: URISyntaxException) {
            throw Invalid.Malformed
        }
        val scheme = uri.scheme?.lowercase() ?: throw Invalid.Malformed
        if (scheme != "https" && scheme != "http") throw Invalid.UnsupportedScheme(scheme)
        val host = uri.host?.lowercase()?.takeIf { it.isNotEmpty() } ?: throw Invalid.Malformed
        if (scheme == "http" && !isLocalNetworkHost(host)) throw Invalid.InsecureRemoteHost

        val path = (uri.rawPath ?: "").trimEnd('/')
        val port = if (uri.port != -1) ":${uri.port}" else ""
        return "$scheme://$host$port$path"
    }

    /**
     * Whether plain HTTP may reach this host: loopback, `.local`, unqualified
     * names, and the private IPv4 and IPv6 ranges. Anything else has to be
     * HTTPS, or a password and a long-lived token cross the internet in the
     * clear. The app enforces this itself because Android's network security
     * config can't express address ranges.
     */
    fun isLocalNetworkHost(rawHost: String): Boolean {
        val host = rawHost.lowercase()
        if (host.startsWith("[") && host.endsWith("]")) return isLocalIPv6(host.drop(1).dropLast(1))
        if (host.contains(":")) return isLocalIPv6(host)

        // `134744072` and `0x8080808` both resolve to 8.8.8.8: only a
        // canonical dotted quad is range-checked; every other numeric
        // spelling is refused rather than mistaken for an unqualified LAN name.
        if (isNumericAddress(host)) return isPrivateIPv4(host)

        if (host == "localhost" || host.endsWith(".local")) return true
        // An unqualified name ("nas") resolves on the local network.
        return !host.contains(".")
    }

    private fun isNumericAddress(host: String): Boolean {
        val parts = host.split(".")
        return parts.isNotEmpty() && parts.all { part ->
            if (part.startsWith("0x")) {
                val digits = part.drop(2)
                digits.isNotEmpty() && digits.all { it.isDigit() || it.lowercaseChar() in 'a'..'f' }
            } else {
                part.isNotEmpty() && part.all { it in '0'..'9' }
            }
        }
    }

    private fun isPrivateIPv4(host: String): Boolean {
        val octets = host.split(".")
        if (octets.size != 4 || !octets.all(::isCanonicalOctet)) return false
        val first = octets[0].toInt()
        val second = octets[1].toInt()
        return when (first) {
            10, 127 -> true
            172 -> second in 16..31
            192 -> second == 168
            169 -> second == 254
            else -> false
        }
    }

    /** Plain decimal 0–255 without leading zeros (which some resolvers read as octal). */
    private fun isCanonicalOctet(octet: String): Boolean {
        if (octet.isEmpty() || octet.length > 3 || !octet.all { it in '0'..'9' }) return false
        if (octet != "0" && octet.startsWith("0")) return false
        return octet.toInt() in 0..255
    }

    /** Judged on the parsed bytes, not the spelling, since IPv6 has many. */
    private fun isLocalIPv6(raw: String): Boolean {
        val address = raw.substringBefore('%')
        // Only hex digits, colons and dots: never let a name reach the resolver.
        if (!address.contains(':') || !address.all { it.isDigit() || it.lowercaseChar() in 'a'..'f' || it == ':' || it == '.' }) {
            return false
        }
        val parsed = runCatching { InetAddress.getByName(address) }.getOrNull() ?: return false
        if (parsed is Inet4Address) {
            // An IPv4-mapped address (::ffff:192.168.1.10) arrives as IPv4.
            return isPrivateIPv4(parsed.hostAddress ?: return false)
        }
        if (parsed !is Inet6Address) return false
        val bytes = parsed.address.map { it.toInt() and 0xFF }
        if (bytes.subList(0, 15).all { it == 0 } && bytes[15] == 1) return true // ::1
        if (bytes[0] and 0xFE == 0xFC) return true // fc00::/7
        if (bytes[0] == 0xFE && bytes[1] and 0xC0 == 0x80) return true // fe80::/10
        return false
    }

    /**
     * Short label for a base URL: the host, with port and path. The scheme is
     * spelled out only for plain HTTP, since then the password travels unencrypted.
     */
    fun displayName(baseUrl: String): String {
        val uri = runCatching { URI(baseUrl) }.getOrNull() ?: return baseUrl
        val prefix = if (uri.scheme?.lowercase() == "http") "http://" else ""
        val port = if (uri.port != -1) ":${uri.port}" else ""
        return prefix + (uri.host ?: baseUrl) + port + (uri.rawPath ?: "")
    }
}
