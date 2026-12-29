package net.timehex.app.tracking

import net.timehex.app.api.ApiError
import net.timehex.app.api.TransportFailure
import net.timehex.app.model.ActionResult

/**
 * A mutating call's outcome, flattened so a thrown [ApiError] and an
 * `ActionResult` with `Success == false` are handled the same way.
 */
data class ActionOutcome(
    val success: Boolean,
    val message: String,
    /** The request may have committed even though no usable answer arrived. */
    val isUnconfirmed: Boolean = false,
) {
    companion object {
        val Ok = ActionOutcome(true, "")
        const val OFFLINE = "You're offline. TimeHex can't save changes until you're back online."

        val UnconfirmedCreate = ActionOutcome(
            success = false,
            message = "TimeHex couldn't confirm whether the entry was added. Check your entries before adding it again.",
            isUnconfirmed = true,
        )

        fun failure(error: Throwable, fallback: String): ActionOutcome {
            if (error !is ApiError) return ActionOutcome(false, fallback, isUnconfirmed = true)
            val unconfirmed = when (error) {
                // Connection setup failed before a write could reach the server.
                is ApiError.Transport -> error.failure !in setOf(
                    TransportFailure.CannotFindHost,
                    TransportFailure.CannotConnect,
                    TransportFailure.NotConnected,
                    TransportFailure.SecureConnectionFailed,
                )
                is ApiError.Decoding -> true
                is ApiError.Http -> error.status >= 500 || error.status == 408
                else -> false
            }
            return ActionOutcome(false, error.userMessage, unconfirmed)
        }
    }
}

val ActionResult<*>.outcome: ActionOutcome get() = ActionOutcome(success, message)
