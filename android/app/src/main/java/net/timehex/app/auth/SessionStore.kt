package net.timehex.app.auth

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.withContext
import net.timehex.app.api.AccountDeletionProof
import net.timehex.app.api.ApiClient
import net.timehex.app.api.ApiEnvironment
import net.timehex.app.api.ApiError
import net.timehex.app.api.HttpTransport
import net.timehex.app.api.ServerSelection
import net.timehex.app.api.ServerVersion
import net.timehex.app.api.VersionMismatch
import net.timehex.app.api.authProviders
import net.timehex.app.api.completeEmailVerification
import net.timehex.app.api.createDeviceToken
import net.timehex.app.api.deleteAccount
import net.timehex.app.api.deleteApiKey
import net.timehex.app.api.exchangeCode
import net.timehex.app.api.serverVersion
import net.timehex.app.api.signUp
import net.timehex.app.api.signupAvailability
import net.timehex.app.api.startEmailVerification
import net.timehex.app.model.ActionResult
import net.timehex.app.model.NewApiKey
import java.net.URI
import java.util.TimeZone

/**
 * Owns authentication state for the whole app.
 *
 * The device token is the only thing that persists; everything else is derived
 * at launch. There is no refresh-token dance: the token is long-lived and stays
 * valid until it is revoked from this device or from account settings.
 *
 * Every method runs on the main thread (Compose state); network calls suspend.
 * A request that outlives a server change is recognised by comparing the client
 * it was sent with against the current one, and its answer is dropped.
 */
class SessionStore(
    private val tokenStore: DeviceTokenStoring,
    private val serverSelection: ServerSelection,
    private val deviceName: () -> String,
    private val clientFactory: ClientFactory,
    /** Clears what the signed-out account left behind: snapshot, widgets, notification. */
    private val onSignedOut: suspend () -> Unit = {},
    environment: ApiEnvironment = serverSelection.environment,
) {
    /** Builds the client for one environment. Production passes the real transport and network check. */
    fun interface ClientFactory {
        fun create(
            environment: ApiEnvironment,
            tokenProvider: () -> String?,
            onUnauthorized: suspend (String) -> Unit,
        ): ApiClient

        companion object {
            fun with(transport: HttpTransport, isOnline: () -> Boolean) = ClientFactory { env, token, unauthorized ->
                ApiClient(env, transport, isOnline = isOnline, tokenProvider = token, onUnauthorized = unauthorized)
            }
        }
    }

    sealed interface State {
        /** Reading storage at launch. Brief, but it must not flash sign-in at a signed-in user. */
        data object Restoring : State
        data object SignedOut : State

        /** A native signup has a device token, but the user is on the optional verification step. */
        data class AwaitingEmailVerification(val email: String) : State
        data object SignedIn : State
    }

    enum class EmailDelivery { Unknown, Available, Unavailable }

    enum class SignupAvailability {
        Checking,
        Enabled,
        Disabled,

        /** The POST is still authoritative; the advisory GET couldn't be reached. */
        Unavailable,
    }

    var state: State by mutableStateOf(State.Restoring)
        private set
    var signInError: String? by mutableStateOf(null)
        private set
    var isSigningIn by mutableStateOf(false)
        private set
    var signupAvailability by mutableStateOf(SignupAvailability.Checking)
        private set
    var signupError: String? by mutableStateOf(null)
        private set
    var isSigningUp by mutableStateOf(false)
        private set
    var verificationError: String? by mutableStateOf(null)
        private set
    var verificationNotice: String? by mutableStateOf(null)
        private set

    /** Changes after each successful verification so screens can react without matching copy. */
    var emailVerificationRevision by mutableIntStateOf(0)
        private set
    var isVerifyingEmail by mutableStateOf(false)
        private set
    var isResendingVerification by mutableStateOf(false)
        private set

    /** Whether the server can send email, as last asked at signup. */
    var emailDelivery by mutableStateOf(EmailDelivery.Unknown)
        private set

    /** Which server `client` talks to. Shown wherever you can sign in. */
    var environment: ApiEnvironment by mutableStateOf(environment)
        private set

    /** Rebuilt, never mutated, by [changeServer]. */
    var client: ApiClient by mutableStateOf(makeClient(environment))
        private set

    /** What the current server last said its version is; null until it has. */
    private var serverVersion: ServerVersion? by mutableStateOf(null)

    // Checks can overlap: an answer asked for earlier never replaces one asked for later.
    private var versionReadsStarted = 0
    private var versionReadAnswered = 0

    /** Why nothing but the update screen may show; null while app and server fit, or while nobody could say. */
    val versionMismatch: VersionMismatch? get() = serverVersion?.mismatch

    private var lastCompletedVerificationToken: String? = null

    /**
     * The token is scoped to the environment the client was built for: a client
     * outlives a server change in whatever holds it, and must never pick up the
     * token the next server mints.
     */
    private fun makeClient(environment: ApiEnvironment): ApiClient {
        lateinit var built: ApiClient
        built = clientFactory.create(
            environment,
            { tokenStore.token(environment.credentialScope)?.key },
            { rejected -> if (built === client) credentialRejected(rejected) },
        )
        return built
    }

    // Server

    /**
     * Points the app at a different TimeHex instance. Always signs out: the
     * device token was minted by the old server and means nothing to the new
     * one. Revoking it needs the old client, so that happens first.
     */
    suspend fun changeServer(to: ApiEnvironment) {
        val target = if (to.baseUrl == ApiEnvironment.BuiltIn.baseUrl) ApiEnvironment.BuiltIn else to
        if (target == environment) return

        tokenStore.token(environment.credentialScope)?.let { token ->
            runCatching { client.deleteApiKey(token.apiKeyId) }
                .onFailure { if (it is CancellationException) throw it }
        }

        // No suspension from here to SignedOut: a sign-in started part-way
        // through would post the password to the old server.
        discardCredentialsLocally()
        if (target is ApiEnvironment.Custom) serverSelection.select(target.baseUrl) else serverSelection.clear()
        environment = target
        client = makeClient(target)
        serverVersion = null // `AppRoot` asks the new server
        state = State.SignedOut

        clearSurfaces()
        loadSignupAvailability()
    }

    /**
     * Asks the server for its version: when the app comes forward, when a
     * connection returns, and when the server changes.
     *
     * A read that fails changes nothing. It doesn't keep anyone out, since
     * being offline says nothing about the server's version, and it doesn't
     * lift a mismatch the last answer established.
     */
    suspend fun checkServerVersion() {
        val client = client
        val read = ++versionReadsStarted
        val version = try {
            client.serverVersion()
        } catch (_: ApiError) {
            return
        }
        if (client !== this.client || read < versionReadAnswered) return
        versionReadAnswered = read
        serverVersion = version
    }

    /** Asked before credentials are sent, in case the check at launch hasn't answered yet. */
    private suspend fun fitsServer(): Boolean {
        if (serverVersion == null) checkServerVersion()
        return versionMismatch == null
    }

    // Sign in

    private var pending: BrowserSignIn? = null

    suspend fun googleAvailable(): Boolean {
        val client = client
        val providers = runCatching { client.authProviders() }
            .onFailure { if (it is CancellationException) throw it }
            .getOrNull()
        return client === this.client && providers?.google == true && providers.nativeConnect
    }

    fun startBrowserSignIn(open: (String) -> Unit) {
        if (state != State.SignedOut || isSigningIn || isSigningUp) return
        signInError = null
        val attempt = BrowserSignIn(environment.baseUrl)
        pending = attempt
        try {
            open(attempt.url)
        } catch (_: android.content.ActivityNotFoundException) {
            pending = null
            signInError = "Couldn't open a browser. Install a browser and try again."
        }
    }

    suspend fun finishBrowserSignIn(link: String) {
        val attempt = pending ?: return
        val code = attempt.code(link) ?: return
        pending = null
        if (state != State.SignedOut || isSigningUp) return
        performSignIn { it.exchangeCode(code, attempt.verifier) }
    }

    suspend fun signIn(email: String, password: String) {
        val trimmed = email.trim()
        if (trimmed.isEmpty() || password.isEmpty()) {
            signInError = "Enter your email and password."
            return
        }
        performSignIn { client -> client.createDeviceToken(trimmed, password, deviceName()) }
    }

    // Signup

    suspend fun signUp(username: String, email: String, password: String, passwordConfirmation: String) {
        if (isSigningUp) return
        val name = username.trim()
        // The server folds case itself, A–Z only: lowercasing É here would register an
        // address that the same typed address can't sign in to.
        val address = email.trim()
        SignupValidation.error(name, address, password, passwordConfirmation)?.let {
            signupError = it
            return
        }

        isSigningUp = true
        pending = null
        signupError = null
        signInError = null
        val client = client
        try {
            if (!fitsServer() || client !== this.client) return
            val result = client.signUp(name, address, password, TimeZone.getDefault().id, deviceName())
            // As in performSignIn: an account on a server just left isn't this session's.
            if (client !== this.client) return

            val newKey = result.responseObject
            if (!result.success || newKey == null) {
                signupError = if (result.isRateLimited) {
                    "Too many accounts have been created from this network. Please try again later."
                } else {
                    gatedRejectionMessage(result, client) ?: signupError
                }
                return
            }

            tokenStore.save(DeviceToken(newKey.key, newKey.id, client.environment.credentialScope))
            verificationError = null
            // Signup succeeds whether or not an email went out; only the capability list says if one could.
            val providers = runCatching { client.authProviders() }
                .onFailure { if (it is CancellationException) throw it }
                .getOrNull()
            if (client !== this.client) return
            emailDelivery = when {
                providers == null -> EmailDelivery.Unknown
                providers.email -> EmailDelivery.Available
                else -> EmailDelivery.Unavailable
            }
            verificationNotice = if (emailDelivery == EmailDelivery.Available) "We sent a verification link to $address." else null
            state = State.AwaitingEmailVerification(address)
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (error: Exception) {
            if (client !== this.client) return
            signupError = (error as? ApiError)?.userMessage ?: "Couldn't create your account. Please try again."
        } finally {
            isSigningUp = false
        }
    }

    fun resetSignup() {
        pending = null
        signupError = null
        signInError = null
        verificationError = null
        verificationNotice = null
    }

    // Email verification

    suspend fun resendVerificationEmail() {
        isResendingVerification = true
        verificationError = null
        verificationNotice = null
        val client = client
        try {
            val result = client.startEmailVerification()
            if (client !== this.client) return
            if (result.success) {
                verificationNotice = "A new verification email is on its way."
            } else {
                verificationError = if (result.isRateLimited) {
                    "Too many requests. Please wait before sending another email."
                } else {
                    result.responseObject ?: "Couldn't send another email. Please try again."
                }
            }
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (error: Exception) {
            // After a 401 the session is already signed out; an error set now
            // would resurface as the next session's first alert.
            if (client !== this.client || state == State.SignedOut) return
            verificationError = (error as? ApiError)?.userMessage ?: "Couldn't send another email. Please try again."
        } finally {
            isResendingVerification = false
        }
    }

    suspend fun completeEmailVerification(input: String) {
        val token = EmailVerificationLink.token(input)
        if (token == null) {
            verificationError = "Paste the verification link or token from your email."
            return
        }
        if (isVerifyingEmail || token == lastCompletedVerificationToken) return

        isVerifyingEmail = true
        verificationError = null
        verificationNotice = null
        val client = client
        try {
            val result = client.completeEmailVerification(token)
            if (client !== this.client) return
            if (!result.success) {
                verificationError = result.message
                return
            }
            verificationNotice = "Your email has been verified."
            emailVerificationRevision += 1
            lastCompletedVerificationToken = token
            state = if (tokenStore.token(environment.credentialScope) == null) State.SignedOut else State.SignedIn
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (error: Exception) {
            if (client !== this.client) return
            verificationError = (error as? ApiError)?.userMessage ?: "Couldn't verify your email. Please try again."
        } finally {
            isVerifyingEmail = false
        }
    }

    /**
     * Entry point for the `/verifyemail` link. The link only means something
     * to the server that sent it, so one from another server is refused rather
     * than its token handed to this one.
     */
    suspend fun handleIncomingLink(link: String) {
        val uri = runCatching { URI(link) }.getOrNull() ?: return
        if (uri.path != "/verifyemail") return
        if (!EmailVerificationLink.isFrom(environment, link)) {
            verificationNotice = null
            verificationError = EmailVerificationLink.foreignLinkMessage(link, environment)
            return
        }
        completeEmailVerification(link)
    }

    /** The one path from a minted device token to a session. */
    private suspend fun performSignIn(request: suspend (ApiClient) -> ActionResult<NewApiKey>) {
        if (isSigningIn) return
        isSigningIn = true
        pending = null
        signInError = null
        signupError = null
        verificationNotice = null
        verificationError = null
        val client = client
        try {
            if (!fitsServer() || client !== this.client) return
            val result = request(client)
            // Servers changed in flight: the key stays on the old account, as if the app died.
            if (client !== this.client) return

            val newKey = result.responseObject
            if (!result.success || newKey == null) {
                // Throttling is a domain failure, not HTTP 429; the raw message is developer-facing.
                signInError = if (result.isRateLimited) "Too many attempts. Wait a minute and try again." else result.message
                return
            }
            tokenStore.save(DeviceToken(newKey.key, newKey.id, client.environment.credentialScope))
            signInError = null
            state = State.SignedIn
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (error: Exception) {
            if (client !== this.client) return
            signInError = (error as? ApiError)?.userMessage ?: "Couldn't sign in. Please try again."
        } finally {
            isSigningIn = false
        }
    }

    /** Why signup was refused, per the capability endpoint; null when the server changed meanwhile. */
    private suspend fun gatedRejectionMessage(result: ActionResult<NewApiKey>, client: ApiClient): String? {
        val availability = runCatching { client.signupAvailability() }
            .onFailure { if (it is CancellationException) throw it }
            .getOrNull()
        if (client !== this.client) return null
        if (availability != null) {
            signupAvailability = if (availability.enabled) SignupAvailability.Enabled else SignupAvailability.Disabled
        }
        return if (availability?.enabled == false) "TimeHex isn't accepting new accounts right now." else result.message
    }

    // Lifecycle

    /** Resolves launch-time state from storage without a round trip; a revoked token surfaces as a 401. */
    /**
     * Once per process: the store outlives the activity, and a recreated one
     * mustn't turn "verify your email" back into signed in.
     */
    fun restore() {
        if (state != State.Restoring) return
        state = if (tokenStore.token(environment.credentialScope) == null) State.SignedOut else State.SignedIn
    }

    suspend fun loadSignupAvailability() {
        signupAvailability = SignupAvailability.Checking
        val client = client
        try {
            val availability = client.signupAvailability()
            if (client !== this.client) return
            signupAvailability = if (availability.enabled) SignupAvailability.Enabled else SignupAvailability.Disabled
        } catch (cancelled: CancellationException) {
            if (client === this.client) signupAvailability = SignupAvailability.Checking
            throw cancelled
        } catch (_: Exception) {
            if (client !== this.client) return
            // A failed check is no claim that signup is disabled.
            signupAvailability = SignupAvailability.Unavailable
        }
    }

    // Sign out

    /**
     * Revokes the token server-side, then clears it locally, even if the revoke
     * fails (or an offline user would be stuck signed in), unless another
     * sign-in took over during the revoke.
     */
    suspend fun signOut() {
        val client = client
        val token = tokenStore.token(environment.credentialScope)
        if (token != null) {
            runCatching { client.deleteApiKey(token.apiKeyId) }
                .onFailure { if (it is CancellationException) throw it }
        }
        if (client !== this.client || tokenStore.load()?.key != token?.key) return
        discardCredentials()
    }

    /**
     * Deletes the account on the server, then drops this device's token, which
     * died with it.
     *
     * Returns why the account was not deleted, in words for the user, or null
     * when there is nothing to say: it is gone, or the session has ended. What
     * a finished deletion leaves for the user to do in their Apple Account goes
     * to the sign-in screen, which is where they end up.
     */
    suspend fun deleteAccount(proof: AccountDeletionProof): String? {
        val client = client
        val token = tokenStore.token(environment.credentialScope)
        val notice = try {
            val result = client.deleteAccount(proof)
            if (client !== this.client) return null
            if (!result.success) {
                return result.responseObject?.takeIf { it.isNotBlank() }
                    ?: "Couldn't delete your account. Please try again."
            }
            result.responseObject?.takeIf { it.isNotBlank() }
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: ApiError.Unauthorized) {
            // The client has already ended the session. A second try after a
            // lost response lands here: the first one did delete the account.
            return null
        } catch (error: Exception) {
            if (client !== this.client) return null
            return (error as? ApiError)?.userMessage ?: "Couldn't delete your account. Please try again."
        }

        // As in `signOut`: a sign-in that took over meanwhile is not this account's.
        if (client !== this.client || tokenStore.load()?.key != token?.key) return null
        discardCredentials(notice = notice)
        return null
    }

    private suspend fun discardCredentials(notice: String? = null) {
        discardCredentialsLocally()
        verificationNotice = notice
        state = State.SignedOut
        clearSurfaces()
    }

    /**
     * Takes the account off the widgets, notification and shortcuts. Not
     * cancellable: the caller is often a signed-in screen's request, and the
     * SignedOut state just set tears that screen down, which would otherwise
     * stop the cleanup part-way and leave the old account on the launcher.
     */
    private suspend fun clearSurfaces() = withContext(NonCancellable) { onSignedOut() }

    /** Only the refused token is dead; a slow request can outlive a re-sign-in. */
    private suspend fun credentialRejected(rejectedToken: String) {
        if (tokenStore.load()?.key != rejectedToken) return
        discardCredentials()
    }

    private fun discardCredentialsLocally() {
        tokenStore.clear()
        pending = null
        emailDelivery = EmailDelivery.Unknown
        signInError = null
        signupError = null
        verificationError = null
        verificationNotice = null
        lastCompletedVerificationToken = null
    }

    fun continueWithoutVerification() {
        verificationError = null
        verificationNotice = null
        state = State.SignedIn
    }

    fun clearVerificationFeedback() {
        verificationError = null
        verificationNotice = null
    }

    fun clearSignInError() {
        signInError = null
    }
}
