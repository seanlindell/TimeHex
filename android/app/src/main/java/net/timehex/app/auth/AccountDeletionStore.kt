package net.timehex.app.auth

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException
import net.timehex.app.api.AccountDeletionProof
import net.timehex.app.api.ApiError
import net.timehex.app.api.authProviders
import net.timehex.app.api.loginMethods
import net.timehex.app.api.startAccountDeletion

/**
 * What the delete-account screen asks for, and how far it has got.
 *
 * The server wants fresh proof before it deletes anything: the password, or
 * for an account without one a code it emails.
 */
class AccountDeletionStore(private val session: SessionStore) {
    sealed interface Confirmation {
        data object Loading : Confirmation
        data object Password : Confirmation
        data object EmailedCode : Confirmation

        /** No password, and the server can't send the code either. */
        data object Unavailable : Confirmation
        data class Failed(val message: String) : Confirmation
    }

    var confirmation: Confirmation by mutableStateOf(Confirmation.Loading)
        private set
    var isSendingCode by mutableStateOf(false)
        private set
    var hasSentCode by mutableStateOf(false)
        private set
    var isDeleting by mutableStateOf(false)
        private set
    var error: String? by mutableStateOf(null)
        private set

    suspend fun load() {
        confirmation = Confirmation.Loading
        val client = session.client
        try {
            val next = if (client.loginMethods().password) {
                Confirmation.Password
            } else if (client.authProviders().email) {
                Confirmation.EmailedCode
            } else {
                Confirmation.Unavailable
            }
            if (client !== session.client) return
            confirmation = next
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (error: Exception) {
            if (client !== session.client || session.state == SessionStore.State.SignedOut) return
            confirmation = Confirmation.Failed(
                (error as? ApiError)?.userMessage ?: "Couldn't load your account. Please try again.",
            )
        }
    }

    suspend fun sendCode() {
        if (isSendingCode || isDeleting) return
        isSendingCode = true
        error = null
        val client = session.client
        try {
            val result = client.startAccountDeletion()
            if (client !== session.client) return
            if (result.success) {
                hasSentCode = true
            } else {
                error = result.responseObject?.takeIf { it.isNotBlank() }
                    ?: "Couldn't send the code. Please try again."
            }
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (error: Exception) {
            if (client !== session.client || session.state == SessionStore.State.SignedOut) return
            this.error = (error as? ApiError)?.userMessage ?: "Couldn't send the code. Please try again."
        } finally {
            isSendingCode = false
        }
    }

    /** [input] is the password or the emailed code, whichever [confirmation] asks for. */
    suspend fun delete(input: String) {
        if (isDeleting) return
        val proof = proof(input) ?: return
        isDeleting = true
        error = null
        try {
            error = session.deleteAccount(proof)
        } finally {
            isDeleting = false
        }
    }

    /** Null while there is nothing to send. */
    fun proof(input: String): AccountDeletionProof? = when (confirmation) {
        Confirmation.Password -> {
            // As typed: a password may start or end with a space.
            if (input.isEmpty()) null else AccountDeletionProof.Password(input)
        }
        Confirmation.EmailedCode -> {
            // Copying out of an email often takes a space or newline along.
            val code = input.trim()
            if (code.isEmpty()) null else AccountDeletionProof.EmailedCode(code)
        }
        Confirmation.Loading, Confirmation.Unavailable, is Confirmation.Failed -> null
    }
}
