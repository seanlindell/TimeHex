package net.timehex.app.api

import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle

/** How a request failed to reach the server, mapped from the JVM's exceptions. */
enum class TransportFailure {
    TimedOut,
    ConnectionLost,
    CannotConnect,
    CannotFindHost,
    NotConnected,
    SecureConnectionFailed,
    Unknown,
}

/**
 * Everything a request can fail with. The API only uses HTTP status for
 * transport problems; a refused action is HTTP 200 with `Success == false`.
 */
sealed class ApiError(message: String) : Exception(message) {
    /** Missing, invalid or revoked credentials: the only fix is signing in again. */
    data object Unauthorized : ApiError("unauthorized")

    /** The token is read-only and the request was a write. */
    data object ReadOnlyKey : ApiError("read-only key")

    /** Deliberately not `Unauthorized`: signing in again would loop. */
    data class AccountSuspended(val until: Instant?) : ApiError("account suspended")

    data class Http(val status: Int, val body: String?) : ApiError("HTTP $status")

    data class Transport(val failure: TransportFailure) : ApiError("transport $failure")

    data class Decoding(val path: String, val description: String) : ApiError("decoding $path")

    data class InvalidUrl(val path: String) : ApiError("invalid url $path")

    /** Whether retrying the identical GET could plausibly succeed. Never 4xx. */
    val isTransient: Boolean
        get() = when (this) {
            is Transport -> failure in setOf(
                TransportFailure.TimedOut,
                TransportFailure.ConnectionLost,
                TransportFailure.CannotConnect,
                TransportFailure.CannotFindHost,
                TransportFailure.NotConnected,
            )
            is Http -> status == 408 || status == 429 || status in 500..599
            else -> false
        }

    /** The device is offline, as opposed to the server being unhappy. */
    val isOffline: Boolean
        get() = this is Transport && failure == TransportFailure.NotConnected

    /** Copy safe to show a user. Deliberately vague about server internals. */
    val userMessage: String
        get() = when (this) {
            Unauthorized -> "Your session has expired. Please sign in again."
            ReadOnlyKey -> "This device is signed in with a read-only key and can't make changes."
            is AccountSuspended -> until?.let {
                val text = DateTimeFormatter.ofLocalizedDateTime(FormatStyle.MEDIUM, FormatStyle.SHORT)
                    .withZone(ZoneId.systemDefault()).format(it)
                "This account is suspended until $text."
            } ?: "This account is suspended."
            is Http -> "TimeHex ran into a problem. Please try again."
            is Transport -> if (failure == TransportFailure.NotConnected) {
                "You're offline. Check your connection and try again."
            } else {
                "Couldn't reach TimeHex. Please try again."
            }
            is Decoding -> "TimeHex sent something this version of the app didn't understand."
            is InvalidUrl -> "That server address isn't valid."
        }
}
