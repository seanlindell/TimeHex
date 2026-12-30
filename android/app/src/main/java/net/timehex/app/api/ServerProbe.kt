package net.timehex.app.api

/**
 * Checks an address is a TimeHex server before the app commits to it, so a
 * typo surfaces now rather than at the next sign-in as a credentials error.
 * `GET /api/auth/signup` is public, cheap and TimeHex-shaped.
 */
class ServerProbe(private val transport: HttpTransport = UrlConnectionTransport(10_000, 10_000)) {
    sealed class Outcome {
        data class Reachable(val signupEnabled: Boolean) : Outcome()
        data class Unreachable(val error: ApiError) : Outcome()
        data object NotTimeHex : Outcome()

        /** A TimeHex server this app doesn't fit; `server` is its display name. */
        data class Incompatible(val mismatch: VersionMismatch, val server: String) : Outcome()

        val message: String
            get() = when (this) {
                is Reachable -> ""
                is Unreachable -> if (error.isOffline) {
                    "You're offline. Check your connection and try again."
                } else {
                    "Couldn't reach that server. Check the address and that it's running."
                }
                NotTimeHex -> "That address answered, but it isn't a TimeHex server."
                is Incompatible -> mismatch.message(server)
            }
    }

    suspend fun check(baseUrl: String, isOnline: () -> Boolean = { true }): Outcome {
        // No token and no retries: a wrong address shouldn't cost three timeouts.
        val client = ApiClient(ApiEnvironment.Custom(baseUrl), transport, RetryPolicy.None, isOnline)
        return try {
            val signupEnabled = client.signupAvailability().enabled
            // A version that can't be read doesn't stand in the way (`SessionStore.checkServerVersion`).
            val mismatch = try {
                client.serverVersion().mismatch
            } catch (_: ApiError) {
                null
            }
            mismatch?.let { Outcome.Incompatible(it, client.environment.displayName) } ?: Outcome.Reachable(signupEnabled)
        } catch (error: ApiError) {
            when (error) {
                is ApiError.Transport -> Outcome.Unreachable(error)
                // Up but unhealthy is 5xx; a 404 or a login wall means a wrong address.
                is ApiError.Http -> if (error.status in 500..599) Outcome.Unreachable(error) else Outcome.NotTimeHex
                else -> Outcome.NotTimeHex
            }
        }
    }
}
