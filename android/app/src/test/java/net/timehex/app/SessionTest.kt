package net.timehex.app

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.runTest
import net.timehex.app.api.ApiClient
import net.timehex.app.api.ApiEnvironment
import net.timehex.app.api.RetryPolicy
import net.timehex.app.api.ServerSelection
import net.timehex.app.auth.DeviceToken
import net.timehex.app.auth.InMemoryDeviceTokenStore
import net.timehex.app.auth.SessionStore
import net.timehex.app.api.HttpRequest
import net.timehex.app.api.HttpResponse
import net.timehex.app.api.HttpTransport
import net.timehex.app.sync.TrackingSnapshot
import net.timehex.app.sync.TrackingSnapshotStore
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SessionStoreTest {
    private val home = "https://timehex.example.com"
    private val transport = FakeTransport()
    private val tokens = InMemoryDeviceTokenStore()
    private val prefs = FakeSharedPreferences()
    private var signedOutCount = 0

    private fun session(): SessionStore {
        val selection = ServerSelection(prefs)
        selection.select(home)
        return SessionStore(
            tokenStore = tokens,
            serverSelection = selection,
            deviceName = { "Test device" },
            clientFactory = { env, token, unauthorized ->
                ApiClient(env, transport, RetryPolicy.None, tokenProvider = token, onUnauthorized = unauthorized)
            },
            onSignedOut = { signedOutCount += 1 },
        )
    }

    @Test
    fun browserSignInRequiresCurrentStateAndExchangesOnce() = runTest {
        transport.respond("auth/providers", """{"Google":true}""")
        transport.respond("auth/providers", """{"Google":false,"NativeConnect":true}""")
        transport.respond("auth/providers", """{"Google":true,"NativeConnect":true}""")
        transport.respond("auth/clienttoken", """{"Success":true,"Message":"","ResponseObject":{"Id":12,"Key":"minted"}}""")
        val session = session()
        session.restore()
        assertFalse(session.googleAvailable())
        assertFalse(session.googleAvailable())
        assertTrue(session.googleAvailable())
        var url = ""
        session.startBrowserSignIn { url = it }
        assertTrue(url.startsWith("$home/connect?native=android&challenge="))
        val link = "net.timehex.app://connect?code=${"a".repeat(43)}&state=${url.substringAfter("&state=")}"
        session.finishBrowserSignIn(link + "&state=bad")
        session.finishBrowserSignIn(link.replace("://connect", "://example.com"))
        session.finishBrowserSignIn(link.dropLast(1))
        assertNull(tokens.load())
        session.finishBrowserSignIn(link)
        session.finishBrowserSignIn(link)
        assertEquals(DeviceToken("minted", 12, home), tokens.load())
        val request = transport.requests("auth/clienttoken").single()
        assertNull(request.headers["Authorization"])
        val verifier = request.bodyText!!.substringAfter("\"codeVerifier\":\"").substringBefore('"')
        val digest = java.security.MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray())
        assertEquals(url.substringAfter("challenge=").substringBefore("&"), java.util.Base64.getUrlEncoder().withoutPadding().encodeToString(digest))
    }

    @Test
    fun switchingServersForgetsAPendingBrowserSignIn() = runTest {
        val session = session()
        session.restore()
        var url = ""
        session.startBrowserSignIn { url = it }
        transport.respond("auth/signup", """{"Enabled":true}""")
        session.changeServer(ApiEnvironment.Custom("https://other.example"))
        session.finishBrowserSignIn("net.timehex.app://connect?code=${"a".repeat(43)}&state=${url.substringAfter("&state=")}")
        assertTrue(transport.requests("auth/clienttoken").isEmpty())
    }

    @Test
    fun signingInStoresATokenScopedToTheServer() = runTest {
        transport.respond("auth/token", """{"Success":true,"Message":"","ResponseObject":{"Id":12,"Key":"minted"}}""")
        val session = session()
        session.restore()
        assertEquals(SessionStore.State.SignedOut, session.state)
        session.signIn(" person@example.com ", "correct horse")
        assertEquals(SessionStore.State.SignedIn, session.state)
        assertEquals(DeviceToken("minted", 12, home), tokens.load())
        assertTrue(transport.requests("auth/token").single().bodyText!!.contains("\"email\":\"person@example.com\""))
        assertNull(transport.requests("auth/token").single().headers["Authorization"])
    }

    @Test
    fun signupSendsTheAddressAsTypedForTheServerToFold() = runTest {
        transport.respond("auth/signup", """{"Success":true,"Message":"","ResponseObject":{"Id":5,"Key":"minted"}}""")
        val session = session()
        session.restore()
        session.signUp("Élodie", " Élodie@Example.com ", "correct horse", "correct horse")
        val body = transport.requests("auth/signup").single().bodyText!!
        // The server lowercases A–Z only, at signup and sign-in alike.
        assertTrue(body, body.contains("\"email\":\"Élodie@Example.com\""))
    }

    @Test
    fun aRefusalShowsTheServersMessageAndThrottlingIsExplained() = runTest {
        transport.respond("auth/token", """{"Success":false,"Message":"Invalid email or password."}""")
        transport.respond("auth/token", """{"Success":false,"Message":"Rate limit exceeded (loginIp)"}""")
        val session = session()
        session.restore()
        session.signIn("person@example.com", "wrong")
        assertEquals("Invalid email or password.", session.signInError)
        session.signIn("person@example.com", "wrong")
        assertEquals("Too many attempts. Wait a minute and try again.", session.signInError)
        assertEquals(SessionStore.State.SignedOut, session.state)
        session.signIn("", "x")
        assertEquals("Enter your email and password.", session.signInError)
    }

    @Test
    fun aRejectedTokenSignsOut() = runTest {
        tokens.save(DeviceToken("stale", 3, home))
        transport.respond("bucket/all", "{}", status = 401)
        val session = session()
        session.restore()
        assertEquals(SessionStore.State.SignedIn, session.state)
        runCatching { session.client.get<List<Int>>("bucket/all") }
        assertEquals(SessionStore.State.SignedOut, session.state)
        assertNull(tokens.load())
        assertEquals(1, signedOutCount)
    }

    @Test
    fun aRejectionFinishesClearingTheSurfacesWhenItsCallerIsCancelled() = runTest {
        tokens.save(DeviceToken("stale", 3, home))
        transport.respond("bucket/all", "{}", status = 401)
        val cleanupStarted = CompletableDeferred<Unit>()
        val widgetsAnswer = CompletableDeferred<Unit>()
        var cleared = false
        val selection = ServerSelection(prefs).apply { select(home) }
        val session = SessionStore(
            tokens,
            selection,
            { "Test device" },
            { env, token, unauthorized -> ApiClient(env, transport, RetryPolicy.None, tokenProvider = token, onUnauthorized = unauthorized) },
            onSignedOut = {
                cleanupStarted.complete(Unit)
                widgetsAnswer.await()
                cleared = true
            },
        )
        session.restore()
        // A signed-in screen's request: SignedOut tears the screen down mid-cleanup.
        val screen = launch { runCatching { session.client.get<List<Int>>("bucket/all") } }
        cleanupStarted.await()
        assertEquals(SessionStore.State.SignedOut, session.state)
        screen.cancel()
        widgetsAnswer.complete(Unit)
        screen.join()
        assertTrue(cleared)
    }

    @Test
    fun aRejectionOfAnOlderTokenIsIgnored() = runTest {
        tokens.save(DeviceToken("old", 3, home))
        // The request carries "old"; the user signs in again before its 401 lands.
        val racing = HttpTransport { _: HttpRequest ->
            tokens.save(DeviceToken("new", 4, home))
            HttpResponse(401, "{}".toByteArray())
        }
        val selection = ServerSelection(prefs).apply { select(home) }
        val session = SessionStore(
            tokens,
            selection,
            { "Test device" },
            { env, token, unauthorized -> ApiClient(env, racing, RetryPolicy.None, tokenProvider = token, onUnauthorized = unauthorized) },
        )
        session.restore()
        runCatching { session.client.get<List<Int>>("bucket/all") }
        assertEquals(SessionStore.State.SignedIn, session.state)
        assertEquals("new", tokens.load()?.key)
    }

    @Test
    fun signingOutRevokesThenForgets() = runTest {
        tokens.save(DeviceToken("live", 8, home))
        transport.respond("user/deleteApiKey", """{"Success":true}""")
        val session = session()
        session.restore()
        session.signOut()
        assertEquals(SessionStore.State.SignedOut, session.state)
        assertNull(tokens.load())
        val revoke = transport.requests("user/deleteApiKey").single()
        assertEquals("live", revoke.headers["Authorization"])
        assertEquals("""{"id":8}""", revoke.bodyText)
    }

    @Test
    fun signingOutOfflineStillForgets() = runTest {
        tokens.save(DeviceToken("live", 8, home))
        val session = session()
        session.restore()
        session.signOut()
        assertEquals(SessionStore.State.SignedOut, session.state)
        assertNull(tokens.load())
    }

    @Test
    fun changingServerRevokesSignsOutAndRemembersTheChoice() = runTest {
        tokens.save(DeviceToken("live", 8, home))
        transport.respond("user/deleteApiKey", """{"Success":true}""")
        transport.respond("auth/signup", """{"Enabled":false}""")
        val session = session()
        session.restore()
        val other = ApiEnvironment.Custom("http://192.168.1.20:3000")
        session.changeServer(other)
        assertEquals(SessionStore.State.SignedOut, session.state)
        assertEquals(other, session.environment)
        assertEquals("http://192.168.1.20:3000", ServerSelection(prefs).url)
        assertEquals(SessionStore.SignupAvailability.Disabled, session.signupAvailability)
        assertEquals(1, transport.requests("user/deleteApiKey").size)
        assertTrue(transport.requests("auth/signup").single().url.startsWith("http://192.168.1.20:3000/api/"))
        // A token for the old server never authorizes the new one.
        tokens.save(DeviceToken("elsewhere", 1, home))
        assertNull(tokens.token(other.credentialScope))
    }

    @Test
    fun aForeignVerificationLinkIsRefusedWithoutARequest() = runTest {
        tokens.save(DeviceToken("live", 8, home))
        val session = session()
        session.restore()
        session.handleIncomingLink("https://other.example.com/verifyemail?token=abc")
        assertNotNull(session.verificationError)
        assertTrue(transport.requests.isEmpty())
    }
}

class TrackingSnapshotStoreTest {
    @Test
    fun aWriteStartedUnderAnotherSignInIsDropped() {
        var owner: String? = "server#1"
        val store = TrackingSnapshotStore(FakeSharedPreferences()) { owner }
        val claim = store.claim()
        owner = "server#2"
        assertFalse(store.save(TrackingSnapshotFixture.running, claim))
        assertNull(store.load())
        assertTrue(store.save(TrackingSnapshotFixture.running, store.claim()))
        assertNotNull(store.load())
    }

    @Test
    fun anotherAccountNeverReadsTheCache() {
        var owner: String? = "server#1"
        val store = TrackingSnapshotStore(FakeSharedPreferences()) { owner }
        store.save(TrackingSnapshotFixture.running)
        owner = "server#2"
        assertNull(store.load())
        owner = null
        assertNull(store.load())
    }
}

object TrackingSnapshotFixture {
    val running = TrackingSnapshot(
        flow = TrackingSnapshot.Flow(bucketId = 1, bucketName = "Deep work", colorHex = "#22c55e", startedAtMillis = 1_780_000_000_000),
        capturedAtMillis = 1_780_000_100_000,
    )
}
