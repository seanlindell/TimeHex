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

        val message: String
            get() = when (this) {
                is Reachable -> ""
                is Unreachable -> if (error.isOffline) {
                    "You're offline. Check your connection and try again."
                } else {
                    "Couldn't reach that server. Check the address and that it's running."
                }
                NotTimeHex -> "That address answered, but it isn't a TimeHex server."
            }
    }

    suspend fun check(baseUrl: String, isOnline: () -> Boolean = { true }): Outcome {
        // No token and no retries: a wrong address shouldn't cost three timeouts.
        val client = ApiClient(ApiEnvironment.Custom(baseUrl), transport, RetryPolicy.None, isOnline)
        return try {
            Outcome.Reachable(client.signupAvailability().enabled)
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
