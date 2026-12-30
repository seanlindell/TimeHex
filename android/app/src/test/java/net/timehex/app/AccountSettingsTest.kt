package net.timehex.app

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.async
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import net.timehex.app.api.ApiClient
import net.timehex.app.api.ApiEnvironment
import net.timehex.app.api.HttpRequest
import net.timehex.app.api.HttpResponse
import net.timehex.app.api.HttpTransport
import net.timehex.app.api.RetryPolicy
import net.timehex.app.api.TimeHexJson
import net.timehex.app.model.ClockFormat
import net.timehex.app.model.EntryFillType
import net.timehex.app.model.SettingsChange
import net.timehex.app.model.TimezoneOption
import net.timehex.app.model.applying
import net.timehex.app.time.AccountSettingsStore
import net.timehex.app.time.AccountTimeZoneStore
import net.timehex.app.time.TimezoneAliases
import net.timehex.app.ui.settings.matchingZones
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.io.IOException
import java.time.ZoneId

/** Changing the account's settings from the app (#384). */
@OptIn(ExperimentalCoroutinesApi::class)
class AccountSettingsTest {
    private val prefs = FakeSharedPreferences()
    private val saved = """{"Success":true,"Message":"Settings updated","ResponseObject":{"PendingEmail":null}}"""

    private fun stored(clock: String = "12_hour") =
        """{"Username":"sean","Email":"sean@example.com","EmailVerified":true,"TimezoneId":1,"EntryFillType":"end_time","ClockFormat":"$clock"}"""

    private fun refusal(message: String) = """{"Success":false,"Message":"$message","ResponseObject":null}"""

    /** Reads and saves share a path, so the answers are told apart by method. */
    private class Server(var read: suspend () -> String, var save: suspend () -> String) : HttpTransport {
        val requests = mutableListOf<HttpRequest>()
        override suspend fun execute(request: HttpRequest): HttpResponse {
            requests += request
            return HttpResponse(200, (if (request.method == "POST") save() else read()).toByteArray())
        }
    }

    private fun client(transport: HttpTransport) =
        ApiClient(ApiEnvironment.Custom("https://timehex.example.com"), transport, RetryPolicy.None, tokenProvider = { "key" })

    private suspend fun loadedStore(server: Server) = AccountSettingsStore(prefs).also { it.refresh(client(server)) }

    @Test
    fun aSaveSendsPartialAndOnlyTheFieldThatChanged() = runTest {
        val changes = listOf(
            Triple(SettingsChange.Clock(ClockFormat.TwentyFourHour), "clockFormat", "24_hour"),
            Triple(SettingsChange.EntryOwnership(EntryFillType.StartTime), "entryFillType", "start_time"),
            Triple(SettingsChange.Username("Robin"), "username", "Robin"),
        )
        for ((change, key, value) in changes) {
            val server = Server({ stored() }, { saved })
            val store = loadedStore(server)
            val before = store.settings!!
            assertTrue(store.save(change, client(server)).success)

            assertEquals("user/settings", server.requests.last().path)
            val body = TimeHexJson.decodeFromString(JsonObject.serializer(), server.requests.last().bodyText!!)
            assertEquals(mapOf("partial" to JsonPrimitive(true), key to JsonPrimitive(value)), body.toMap())
            assertEquals(before.applying(change), store.settings)
            assertNotEquals(before, store.settings)
            assertNull(store.saving)
        }
    }

    @Test
    fun aSavedClockIsFollowedAtOnceAndRememberedForTheNextLaunch() = runTest {
        val server = Server({ stored() }, { saved })
        val store = loadedStore(server)
        store.save(SettingsChange.Clock(ClockFormat.TwentyFourHour), client(server))
        assertEquals(ClockFormat.TwentyFourHour, store.clockFormat)
        assertEquals(ClockFormat.TwentyFourHour, AccountSettingsStore(prefs).clockFormat)
    }

    @Test
    fun aSavedDayOwnershipCountsTodayAtOnceAndIsRemembered() = runTest {
        val server = Server({ stored() }, { saved })
        val store = loadedStore(server)
        store.save(SettingsChange.EntryOwnership(EntryFillType.StartTime), client(server))
        assertEquals(EntryFillType.StartTime, store.entryFillType)
        assertEquals(EntryFillType.StartTime, AccountSettingsStore(prefs).entryFillType)
        server.save = { refusal("No") }
        store.save(SettingsChange.EntryOwnership(EntryFillType.SplitTime), client(server))
        assertEquals(EntryFillType.StartTime, store.entryFillType)
    }

    @Test
    fun aRefusedSaveSaysWhyAndGoesBackToTheStoredValue() = runTest {
        val server = Server({ stored() }, { refusal("Unknown clock format") })
        val store = loadedStore(server)
        val outcome = store.save(SettingsChange.Clock(ClockFormat.TwentyFourHour), client(server))
        assertFalse(outcome.success)
        assertEquals("Unknown clock format", outcome.message)
        assertEquals(ClockFormat.TwelveHour, store.shown?.clockFormat)
        assertEquals(ClockFormat.TwelveHour, store.clockFormat)
    }

    @Test
    fun aSaveThatFailsSaysWhyAndGoesBackToTheStoredValue() = runTest {
        val server = Server({ stored() }, { throw IOException("down") })
        val store = loadedStore(server)
        val outcome = store.save(SettingsChange.Username("Robin"), client(server))
        assertFalse(outcome.success)
        assertTrue(outcome.message.isNotEmpty())
        assertEquals("sean", store.shown?.username)
    }

    @Test
    fun aSaveWhoseAnswerWasLostCountsWhenTheServerHasIt() = runTest {
        val server = Server({ stored() }, { throw IOException("reset") })
        val store = loadedStore(server)
        server.read = { stored("24_hour") }
        assertTrue(store.save(SettingsChange.Clock(ClockFormat.TwentyFourHour), client(server)).success)
        assertEquals(ClockFormat.TwentyFourHour, store.clockFormat)
    }

    @Test
    fun theChoiceShowsWhileItIsSavedAndAReadFromBeforeItCannotUndoIt() = runTest(UnconfinedTestDispatcher()) {
        val saveAnswer = CompletableDeferred<String>()
        val readAnswer = CompletableDeferred<String>()
        val server = Server({ stored() }, { saveAnswer.await() })
        val store = loadedStore(server)
        server.read = { readAnswer.await() }

        val read = launch { store.refresh(client(server)) }
        val save = async { store.save(SettingsChange.Clock(ClockFormat.TwentyFourHour), client(server)) }
        assertEquals(ClockFormat.TwentyFourHour, store.shown?.clockFormat)
        assertEquals(ClockFormat.TwelveHour, store.settings?.clockFormat)

        saveAnswer.complete(saved)
        assertTrue(save.await().success)
        readAnswer.complete(stored())
        read.join()
        assertEquals(ClockFormat.TwentyFourHour, store.settings?.clockFormat)
    }

    @Test
    fun aSaveThatOutlivesASignOutLeavesTheNextAccountAlone() = runTest(UnconfinedTestDispatcher()) {
        val answer = CompletableDeferred<String>()
        val server = Server({ stored() }, { answer.await() })
        val store = loadedStore(server)
        val save = launch { store.save(SettingsChange.Clock(ClockFormat.TwentyFourHour), client(server)) }
        store.clear()
        answer.complete(saved)
        save.join()
        assertNull(store.settings)
        assertEquals(ClockFormat.Automatic, store.clockFormat)
    }

    // The timezone

    private fun zones(account: String?, device: String = "Asia/Tokyo"): AccountTimeZoneStore {
        prefs.edit().putString(AccountTimeZoneStore.CACHED, account).apply()
        return AccountTimeZoneStore(prefs, TimezoneAliases(File("src/main/assets/timezone_aliases.json").readText())) { ZoneId.of(device) }
    }

    private fun options(vararg names: String) = names.mapIndexed { index, name -> TimezoneOption(index, name) }

    @Test
    fun aZonePickedInSettingsIsSavedAndDoesNotBringThePromptUp() = runTest {
        val server = Server({ "null" }, { """{"Success":true,"Message":"Timezone updated","ResponseObject":null}""" })
        val store = zones("America/Chicago")
        assertTrue(store.update("Europe/Berlin", client(server)).success)
        assertEquals("""{"timezoneName":"Europe/Berlin"}""", server.requests.single().bodyText)
        assertEquals(ZoneId.of("Europe/Berlin"), store.zone)
        assertNull(store.updatingTo)
        store.evaluateMismatch()
        assertTrue(store.hasMismatch)
        assertFalse(store.isPromptingForMismatch)
    }

    @Test
    fun aRefusedZoneSaysWhyAndKeepsTheSavedOne() = runTest {
        val server = Server({ "null" }, { refusal("Unknown timezone: Mars/Base") })
        val store = zones("America/Chicago")
        assertEquals("Unknown timezone: Mars/Base", store.update("Mars/Base", client(server)).message)
        assertEquals("America/Chicago", store.accountTimeZoneName)
    }

    @Test
    fun aZoneWithSeveralNamesIsOfferedOnce() {
        val all = options("Asia/Calcutta", "Asia/Kolkata", "Asia/Tokyo", "Europe/Kiev", "Europe/Kyiv")
        assertEquals(listOf("Asia/Kolkata", "Asia/Tokyo", "Europe/Kyiv"), zones(null).selectable(all).map { it.name })
        // Under the saved name, if that is one of them.
        assertEquals(listOf("Asia/Calcutta", "Asia/Tokyo", "Europe/Kyiv"), zones("Asia/Calcutta").selectable(all).map { it.name })
    }

    @Test
    fun theSearchIgnoresCaseAndTakesASpaceForAnUnderscore() {
        val all = options("America/New_York", "America/Lima", "Asia/Tokyo")
        assertEquals(listOf("America/New_York"), matchingZones(all, "new york").map { it.name })
        assertEquals(listOf("America/New_York"), matchingZones(all, "New_Y").map { it.name })
        assertEquals(all, matchingZones(all, "  "))
        assertTrue(matchingZones(all, "mars").isEmpty())
    }
}
