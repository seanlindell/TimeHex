package net.timehex.app

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import net.timehex.app.api.ApiClient
import net.timehex.app.api.ApiEnvironment
import net.timehex.app.api.AppApiVersion
import net.timehex.app.api.HttpRequest
import net.timehex.app.api.HttpResponse
import net.timehex.app.api.HttpTransport
import net.timehex.app.api.RetryPolicy
import net.timehex.app.api.ServerProbe
import net.timehex.app.api.ServerSelection
import net.timehex.app.api.ServerVersion
import net.timehex.app.api.VersionMismatch
import net.timehex.app.auth.DeviceToken
import net.timehex.app.auth.InMemoryDeviceTokenStore
import net.timehex.app.auth.SessionStore
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException

class ServerCompatibilityTest {
    private val home = "https://timehex.example.com"
    private val tokens = InMemoryDeviceTokenStore()
    private val signupOpen = """{"Enabled":true}"""

    private fun version(server: Int, minimum: Int) = """{"ApiVersion":$server,"MinimumClientApiVersion":$minimum}"""

    private fun session(transport: HttpTransport): SessionStore {
        val selection = ServerSelection(FakeSharedPreferences()).apply { select(home) }
        return SessionStore(
            tokens,
            selection,
            { "Test device" },
            { env, token, unauthorized -> ApiClient(env, transport, RetryPolicy.None, tokenProvider = token, onUnauthorized = unauthorized) },
        ).apply { restore() }
    }

    @Test
    fun bothNumbersHaveToFit() {
        assertNull(ServerVersion(AppApiVersion.OLDEST_SERVER, 1).mismatch)
        assertNull(ServerVersion(AppApiVersion.BUILT_FOR + 10, AppApiVersion.BUILT_FOR).mismatch)
        assertEquals(VersionMismatch.AppTooOld, ServerVersion(99, AppApiVersion.BUILT_FOR + 1).mismatch)
        assertEquals(VersionMismatch.ServerTooOld(0), ServerVersion.BeforeVersioning.mismatch)
    }

    @Test
    fun theProbeRefusesAServerFromBeforeVersioning() = runTest {
        val transport = FakeTransport()
        transport.respond("auth/signup", signupOpen)
        transport.respond("version", "{}", status = 404)
        val outcome = ServerProbe(transport).check(home)
        assertEquals(ServerProbe.Outcome.Incompatible(VersionMismatch.ServerTooOld(0), "timehex.example.com"), outcome)
        assertTrue(outcome.message, outcome.message.contains("API version ${AppApiVersion.OLDEST_SERVER} or later"))
    }

    @Test
    fun theProbeAcceptsAServerWhoseVersionCannotBeRead() = runTest {
        val transport = FakeTransport()
        transport.respond("auth/signup", signupOpen)
        assertEquals(ServerProbe.Outcome.Reachable(true), ServerProbe(transport).check(home))
    }

    @Test
    fun aServerTooOldIsNamedBeforeAnyCredentialsAreSent() = runTest {
        val transport = FakeTransport()
        transport.respond("version", "{}", status = 404)
        transport.respond("auth/signup", signupOpen)
        val session = session(transport)
        session.signIn("person@example.com", "correct horse")
        assertEquals(VersionMismatch.ServerTooOld(0), session.versionMismatch)
        assertTrue(transport.requests("auth/token").isEmpty())
        assertNull(transport.requests("version").single().headers["Authorization"])
    }

    @Test
    fun a404FromAProxyIsNotAnOldServer() = runTest {
        val transport = FakeTransport()
        transport.respond("version", "404 page not found", status = 404)
        transport.respond("auth/signup", "404 page not found", status = 404)
        val session = session(transport)
        session.checkServerVersion()
        assertNull(session.versionMismatch)
    }

    @Test
    fun aFailedReadNeitherBlocksNorUnblocks() = runTest {
        tokens.save(DeviceToken("live", 8, home))
        var answer: String? = null
        val session = session { _: HttpRequest -> HttpResponse(200, (answer ?: throw IOException("offline")).toByteArray()) }
        session.checkServerVersion()
        assertNull(session.versionMismatch)
        answer = version(99, AppApiVersion.BUILT_FOR + 1)
        session.checkServerVersion()
        assertEquals(VersionMismatch.AppTooOld, session.versionMismatch)
        answer = null
        session.checkServerVersion()
        assertEquals(VersionMismatch.AppTooOld, session.versionMismatch)
        answer = version(AppApiVersion.BUILT_FOR, 1)
        session.checkServerVersion()
        assertNull(session.versionMismatch)
        // Being locked out for a while signs nobody out.
        assertEquals(SessionStore.State.SignedIn, session.state)
    }

    @Test
    fun anAnswerAskedForEarlierNeverReplacesALaterOne() = runTest {
        val slowAnswer = CompletableDeferred<Unit>()
        var asked = 0
        val session = session { _: HttpRequest ->
            asked += 1
            if (asked == 1) {
                slowAnswer.await()
                HttpResponse(200, version(AppApiVersion.BUILT_FOR, 1).toByteArray())
            } else {
                HttpResponse(200, version(99, AppApiVersion.BUILT_FOR + 1).toByteArray())
            }
        }
        val slow = launch { session.checkServerVersion() }
        runCurrent()
        session.checkServerVersion()
        slowAnswer.complete(Unit)
        slow.join()
        assertEquals(VersionMismatch.AppTooOld, session.versionMismatch)
    }

    @Test
    fun anotherServerStartsWithoutTheOldOnesMismatch() = runTest {
        val transport = FakeTransport()
        transport.respond("version", version(99, AppApiVersion.BUILT_FOR + 1))
        transport.respond("auth/signup", signupOpen)
        val session = session(transport)
        session.checkServerVersion()
        assertEquals(VersionMismatch.AppTooOld, session.versionMismatch)
        session.changeServer(ApiEnvironment.Custom("https://other.example.com"))
        assertNull(session.versionMismatch)
    }
}
