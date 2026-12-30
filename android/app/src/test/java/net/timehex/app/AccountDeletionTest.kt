package net.timehex.app

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.runTest
import net.timehex.app.api.AccountDeletionProof
import net.timehex.app.api.ApiClient
import net.timehex.app.api.HttpRequest
import net.timehex.app.api.HttpResponse
import net.timehex.app.api.HttpTransport
import net.timehex.app.api.RetryPolicy
import net.timehex.app.api.ServerSelection
import net.timehex.app.auth.AccountDeletionStore
import net.timehex.app.auth.DeviceToken
import net.timehex.app.auth.InMemoryDeviceTokenStore
import net.timehex.app.auth.SessionStore
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.net.SocketException

class AccountDeletionTest {
    private val home = "https://timehex.example.com"
    private val initialToken = DeviceToken("device-key", 4, home)
    private val prefs = FakeSharedPreferences()
    private var signedOutCount = 0

    private fun signedIn(
        transport: HttpTransport,
        tokens: InMemoryDeviceTokenStore = InMemoryDeviceTokenStore().apply { save(initialToken) },
        onSignedOut: suspend () -> Unit = { signedOutCount += 1 },
    ): Pair<SessionStore, InMemoryDeviceTokenStore> {
        val selection = ServerSelection(prefs).apply { select(home) }
        val session = SessionStore(
            tokenStore = tokens,
            serverSelection = selection,
            deviceName = { "Test device" },
            clientFactory = { env, token, unauthorized ->
                ApiClient(env, transport, RetryPolicy.None, tokenProvider = token, onUnauthorized = unauthorized)
            },
            onSignedOut = onSignedOut,
        )
        session.restore()
        return session to tokens
    }

    @Test
    fun anAccountWithAPasswordIsDeletedWithItAndTheSessionEnds() = runTest {
        val transport = FakeTransport()
        transport.respond("auth/methods", """{"Google":false,"Apple":false,"Password":true}""")
        transport.respond("user/deleteAccount", """{"Success":true,"Message":"Account deleted","ResponseObject":null}""")
        val (session, tokens) = signedIn(transport)
        val store = AccountDeletionStore(session)

        store.load()
        assertEquals(AccountDeletionStore.Confirmation.Password, store.confirmation)
        store.delete(" hunter22 ")

        val request = transport.requests("user/deleteAccount").single()
        assertEquals("device-key", request.headers["Authorization"])
        // Untouched: spaces may be part of the password.
        assertEquals("""{"password":" hunter22 "}""", request.bodyText)
        assertEquals(SessionStore.State.SignedOut, session.state)
        assertNull(tokens.load())
        assertEquals(1, signedOutCount)
        assertNull(store.error)
        assertNull(session.verificationNotice)
        // The key died with the account, so there is nothing to revoke.
        assertTrue(transport.requests("user/deleteApiKey").isEmpty())
    }

    @Test
    fun appleAccessRemainsNoticeIsShownOnSignInUntilNextSignIn() = runTest {
        val notice = "Your account has been deleted. TimeHex may still be listed in your Apple Account."
        val transport = FakeTransport()
        transport.respond("user/deleteAccount", """{"Success":true,"Message":"Account deleted","ResponseObject":"$notice"}""")
        transport.respond("auth/token", """{"Success":true,"Message":"","ResponseObject":{"Id":12,"Key":"minted"}}""")
        val (session, tokens) = signedIn(transport)

        assertNull(session.deleteAccount(AccountDeletionProof.Password("hunter22")))

        assertEquals(SessionStore.State.SignedOut, session.state)
        assertNull(tokens.load())
        assertEquals(1, signedOutCount)
        assertEquals(notice, session.verificationNotice)

        session.signIn("someone@example.com", "hunter22")
        assertEquals(SessionStore.State.SignedIn, session.state)
        assertNull(session.verificationNotice)
    }

    @Test
    fun anAccountWithoutAPasswordIsDeletedWithAnEmailedCode() = runTest {
        val transport = FakeTransport()
        transport.respond("auth/methods", """{"Google":true,"Apple":false,"Password":false}""")
        transport.respond("auth/providers", """{"Google":true,"Apple":false,"Email":true}""")
        transport.respond("email/startAccountDeletion", """{"Success":true,"Message":"Account deletion email sent","ResponseObject":null}""")
        transport.respond("user/deleteAccount", """{"Success":true,"Message":"Account deleted","ResponseObject":null}""")
        val (session, tokens) = signedIn(transport)
        val store = AccountDeletionStore(session)

        store.load()
        assertEquals(AccountDeletionStore.Confirmation.EmailedCode, store.confirmation)
        assertFalse(store.hasSentCode)

        store.sendCode()
        assertTrue(store.hasSentCode)
        assertNull(store.error)
        assertEquals("device-key", transport.requests("email/startAccountDeletion").single().headers["Authorization"])

        store.delete(" the-code\n")

        val request = transport.requests("user/deleteAccount").single()
        assertEquals("""{"token":"the-code"}""", request.bodyText)
        assertEquals(SessionStore.State.SignedOut, session.state)
        assertNull(tokens.load())
        assertEquals(1, signedOutCount)
    }

    @Test
    fun withoutAPasswordOrAnEmailProviderThereIsNothingToOffer() = runTest {
        val transport = FakeTransport()
        transport.respond("auth/methods", """{"Google":false,"Apple":true,"Password":false}""")
        transport.respond("auth/providers", """{"Google":false,"Apple":true,"Email":false}""")
        val (session, _) = signedIn(transport)
        val store = AccountDeletionStore(session)

        store.load()

        assertEquals(AccountDeletionStore.Confirmation.Unavailable, store.confirmation)
        assertNull(store.proof("anything"))
    }

    @Test
    fun refusalsShowTheServersOwnWordsAndKeepTheSession() = runTest {
        val wrongPassword = "The password you entered is incorrect."
        val stillSubscribed = "Your subscription is still active. Cancel it first, then delete your account."
        val tooManyAttempts = "Too many attempts. Please wait a while before trying again."
        val transport = FakeTransport()
        transport.respond("auth/methods", """{"Google":false,"Apple":false,"Password":true}""")
        transport.respond("user/deleteAccount", """{"Success":false,"Message":"Invalid password","ResponseObject":"$wrongPassword"}""")
        transport.respond("user/deleteAccount", """{"Success":false,"Message":"Account still subscribed","ResponseObject":"$stillSubscribed"}""")
        transport.respond("user/deleteAccount", """{"Success":false,"Message":"Too many attempts","ResponseObject":"$tooManyAttempts"}""")
        transport.respond("user/deleteAccount", """{"Success":false,"Message":"Unknown","ResponseObject":null}""")
        val (session, tokens) = signedIn(transport)
        val store = AccountDeletionStore(session)

        store.load()

        store.delete("wrong")
        assertEquals(wrongPassword, store.error)
        assertFalse(store.isDeleting)
        assertEquals(SessionStore.State.SignedIn, session.state)
        assertEquals(initialToken, tokens.load())
        assertEquals(0, signedOutCount)

        store.delete("hunter22")
        assertEquals(stillSubscribed, store.error)
        assertEquals(SessionStore.State.SignedIn, session.state)

        store.delete("hunter22")
        assertEquals(tooManyAttempts, store.error)
        assertEquals(SessionStore.State.SignedIn, session.state)

        store.delete("hunter22")
        assertEquals("Couldn't delete your account. Please try again.", store.error)
        assertEquals(SessionStore.State.SignedIn, session.state)
        assertEquals(initialToken, tokens.load())
        assertEquals(0, signedOutCount)
    }

    @Test
    fun anInvalidEmailedCodeShowsTheServersWordsAndKeepsTheSession() = runTest {
        val expiredCode = "The confirmation code is missing, invalid, or expired. Please request a new one."
        val transport = FakeTransport()
        transport.respond("auth/methods", """{"Google":true,"Apple":false,"Password":false}""")
        transport.respond("auth/providers", """{"Google":true,"Apple":false,"Email":true}""")
        transport.respond("user/deleteAccount", """{"Success":false,"Message":"Invalid token","ResponseObject":"$expiredCode"}""")
        val (session, tokens) = signedIn(transport)
        val store = AccountDeletionStore(session)

        store.load()
        store.delete("expired")

        assertEquals(expiredCode, store.error)
        assertEquals(SessionStore.State.SignedIn, session.state)
        assertEquals(initialToken, tokens.load())
        assertEquals(0, signedOutCount)
    }

    @Test
    fun aCodeThatCouldNotBeSentSaysWhy() = runTest {
        val rateLimited = "Too many requests. Please wait a while before trying again."
        val transport = FakeTransport()
        transport.respond("auth/methods", """{"Google":false,"Apple":true,"Password":false}""")
        transport.respond("auth/providers", """{"Google":false,"Apple":true,"Email":true}""")
        transport.respond("email/startAccountDeletion", """{"Success":false,"Message":"Rate limit exceeded","ResponseObject":"$rateLimited"}""")
        val (session, _) = signedIn(transport)
        val store = AccountDeletionStore(session)

        store.load()
        store.sendCode()

        assertFalse(store.hasSentCode)
        assertEquals(rateLimited, store.error)
    }

    @Test
    fun aFailedLoadCanBeTriedAgain() = runTest {
        val transport = FakeTransport()
        transport.respond("auth/methods", "error", status = 500)
        transport.respond("auth/methods", """{"Google":false,"Apple":false,"Password":true}""")
        val (session, _) = signedIn(transport)
        val store = AccountDeletionStore(session)

        store.load()
        assertEquals(
            AccountDeletionStore.Confirmation.Failed("TimeHex ran into a problem. Please try again."),
            store.confirmation,
        )
        assertEquals(SessionStore.State.SignedIn, session.state)

        store.load()
        assertEquals(AccountDeletionStore.Confirmation.Password, store.confirmation)
    }

    @Test
    fun aSecondTryAfterALostResponseFindsTheAccountGoneAndSignsOut() = runTest {
        var attempts = 0
        val transport = HttpTransport { _: HttpRequest ->
            attempts += 1
            if (attempts == 1) throw SocketException("Connection reset")
            HttpResponse(401, "{}".toByteArray())
        }
        val (session, tokens) = signedIn(transport)

        assertEquals("Couldn't reach TimeHex. Please try again.", session.deleteAccount(AccountDeletionProof.Password("hunter22")))
        assertEquals(SessionStore.State.SignedIn, session.state)
        assertEquals(initialToken, tokens.load())

        assertNull(session.deleteAccount(AccountDeletionProof.Password("hunter22")))
        assertEquals(SessionStore.State.SignedOut, session.state)
        assertNull(tokens.load())
        assertEquals(1, signedOutCount)
    }

    @Test
    fun aSignInThatTookOverWhileDeletingIsKept() = runTest {
        val tokens = InMemoryDeviceTokenStore().apply { save(initialToken) }
        val newer = DeviceToken("another-account", 9, home)
        val transport = HttpTransport { _: HttpRequest ->
            tokens.save(newer)
            HttpResponse(200, """{"Success":true,"Message":"Account deleted","ResponseObject":null}""".toByteArray())
        }
        val (session, _) = signedIn(transport, tokens)

        assertNull(session.deleteAccount(AccountDeletionProof.Password("hunter22")))

        assertEquals(newer, tokens.load())
        assertEquals(SessionStore.State.SignedIn, session.state)
        assertEquals(0, signedOutCount)
    }

    @Test
    fun proofRequiresNonEmptyInputAndTrimsOnlyCodes() = runTest {
        val transport = FakeTransport()
        transport.respond("auth/methods", """{"Google":false,"Apple":false,"Password":true}""")
        transport.respond("auth/methods", """{"Google":true,"Apple":false,"Password":false}""")
        transport.respond("auth/providers", """{"Google":true,"Apple":false,"Email":true}""")
        val (session, _) = signedIn(transport)
        val store = AccountDeletionStore(session)

        assertNull(store.proof("anything"))

        store.load()
        assertNull(store.proof(""))
        assertEquals(AccountDeletionProof.Password(" "), store.proof(" "))

        store.load()
        assertNull(store.proof("  \n\t "))
        assertEquals(AccountDeletionProof.EmailedCode("abc123"), store.proof("  abc123\n"))
    }

    @Test
    fun deletionFinishesClearingSurfacesWhenCallerIsCancelled() = runTest {
        val transport = FakeTransport()
        transport.respond("user/deleteAccount", """{"Success":true,"Message":"Account deleted","ResponseObject":null}""")
        val cleanupStarted = CompletableDeferred<Unit>()
        val widgetsAnswer = CompletableDeferred<Unit>()
        var cleared = false
        val (session, _) = signedIn(transport) {
            cleanupStarted.complete(Unit)
            widgetsAnswer.await()
            cleared = true
        }

        val caller = launch { session.deleteAccount(AccountDeletionProof.Password("hunter22")) }
        cleanupStarted.await()
        assertEquals(SessionStore.State.SignedOut, session.state)
        caller.cancel()
        widgetsAnswer.complete(Unit)
        caller.join()
        assertTrue(cleared)
    }
}
