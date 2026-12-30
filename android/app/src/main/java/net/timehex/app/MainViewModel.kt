package net.timehex.app

import android.app.Application
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.plus
import net.timehex.app.api.ApiClient
import net.timehex.app.auth.SessionStore
import net.timehex.app.ui.SignedInModel

/** What the activity hands to the shell: an app link to act on once the UI can. */
sealed interface PendingLink {
    /** `timehex://track`, optionally asking for the bucket picker. */
    data class Track(val pickBucket: Boolean) : PendingLink

    /** An `https://…/verifyemail?token=…` link. */
    data class VerifyEmail(val url: String) : PendingLink
}

/**
 * Survives configuration changes and owns the signed-in model, rebuilding it
 * (and cancelling the old one's work) whenever the session's client changes,
 * so no screen can talk to a server the session has left, and dropping it at
 * sign-out, so the next account to sign in on this server starts from empty
 * stores and each tab's root rather than the last account's screens.
 */
class MainViewModel(application: Application) : AndroidViewModel(application) {
    val graph = application.graph
    val session get() = graph.session

    var pendingLink by mutableStateOf<PendingLink?>(null)

    private var model: SignedInModel? = null
    private var modelScope: CoroutineScope? = null

    init {
        session.restore()
        // Signing out and back in on the same server keeps the same client, so
        // the client alone can't tell one signed-in session from the next.
        viewModelScope.launch {
            snapshotFlow { session.state }.collect { state ->
                if (state != SessionStore.State.SignedIn) discardModel()
            }
        }
    }

    fun signedInModel(client: ApiClient): SignedInModel {
        model?.takeIf { it.client === client }?.let { return it }
        discardModel()
        // A child of viewModelScope's job, so clearing the view model cancels it too.
        val scope = viewModelScope + SupervisorJob(viewModelScope.coroutineContext[Job])
        modelScope = scope
        return SignedInModel(graph, client, scope).also { model = it }
    }

    private fun discardModel() {
        modelScope?.cancel()
        modelScope = null
        model = null
    }

    /** Verification links are handled whatever the state; the rest wait for the shell. */
    fun handle(link: PendingLink) {
        if (link is PendingLink.VerifyEmail) {
            viewModelScope.launch { session.handleIncomingLink(link.url) }
        } else {
            pendingLink = link
        }
    }
}
