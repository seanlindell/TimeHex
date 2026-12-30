package net.timehex.app

import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.TimePickerState
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.snapshots.Snapshot
import kotlinx.serialization.decodeFromString
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import net.timehex.app.api.ApiClient
import net.timehex.app.api.ApiEnvironment
import net.timehex.app.api.ApiError
import net.timehex.app.api.HttpRequest
import net.timehex.app.api.HttpResponse
import net.timehex.app.api.HttpTransport
import net.timehex.app.api.RetryPolicy
import net.timehex.app.api.TimeHexJson
import net.timehex.app.format.ClockText
import net.timehex.app.model.ClockFormat
import net.timehex.app.model.Entry
import net.timehex.app.model.UserSettings
import net.timehex.app.time.AccountSettingsStore
import net.timehex.app.ui.components.EntryTimeRange
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.ZoneId
import java.util.Locale

/**
 * The account's 12-hour / 24-hour setting (#356): read leniently, applied over
 * the device's clock, and followed by what is already on screen.
 */
class ClockFormatTest {
    private val utc = ZoneId.of("UTC")
    private val afternoon = Instant.parse("2027-01-05T15:05:00Z")
    private val transport = FakeTransport()
    private val prefs = FakeSharedPreferences()

    private fun client(transport: HttpTransport = this.transport) =
        ApiClient(ApiEnvironment.Custom("https://timehex.example.com"), transport, RetryPolicy.None, tokenProvider = { "key" })

    private fun settingsJson(clock: String?) =
        """{"Username":"sean","Email":"sean@example.com","EmailVerified":true,"TimezoneId":1${clock?.let { ""","ClockFormat":$it""" } ?: ""}}"""

    /** Newer JDKs put a narrow no-break space before AM and PM. */
    private fun plain(text: String) = text.replace('\u202F', ' ').replace('\u00A0', ' ')

    private fun time(is24Hour: Boolean, locale: Locale = Locale.US) = plain(ClockText.formatter(is24Hour, utc, locale).format(afternoon))

    @After
    fun forgetTheClock() {
        ApiError.is24HourClock = { false }
    }

    // Decoding

    @Test
    fun settingsCarryTheClock() {
        for (format in ClockFormat.entries) {
            val settings = TimeHexJson.decodeFromString(UserSettings.serializer(), settingsJson("\"${format.value}\""))
            assertEquals(format, settings.clockFormat)
        }
    }

    /** The two are kept apart because a server without the setting can't save it (#384). */
    @Test
    fun aMissingClockIsNone() {
        for (json in listOf(null, "null")) {
            assertNull(TimeHexJson.decodeFromString(UserSettings.serializer(), settingsJson(json)).clockFormat)
        }
    }

    @Test
    fun anUnknownClockIsAutomaticAndLeavesTheOtherSettingsAlone() {
        for (json in listOf("\"swatch_beats\"", "\"\"", "24", "true", "{}", "[\"24_hour\"]")) {
            val settings = TimeHexJson.decodeFromString(UserSettings.serializer(), settingsJson(json))
            assertEquals(json, ClockFormat.Automatic, settings.clockFormat)
            assertEquals("sean@example.com", settings.email)
            assertTrue(settings.emailVerified)
        }
    }

    // Formatting

    @Test
    fun entryRowsKeepLocalClockTimesAndOvernightMarkersAcrossAMove() {
        val entries = TimeHexJson.decodeFromString<List<Entry>>(
            """[
            {"Id":1,"StartTime":1767276000,"EndTime":1767279600,"Tags":[],
             "OwnedStartZone":"America/New_York","OwnedEndZone":"America/New_York"},
            {"Id":2,"StartTime":1767326400,"EndTime":1767333600,"OwnedEndTime":1767330000,"Tags":[],
             "OwnedStartZone":"America/New_York","OwnedEndZone":"America/New_York"},
            {"Id":3,"StartTime":1767333600,"EndTime":1767348000,"Tags":[],
             "OwnedStartZone":"America/New_York","OwnedEndZone":"America/Los_Angeles"},
            {"Id":4,"StartTime":1767351600,"EndTime":1767355200,"Tags":[],"OwnedEndZone":"Unknown/Zone"}
            ]""",
        )
        val zone = ZoneId.of("America/Los_Angeles")
        val clock = ClockText.formatter(true, zone, Locale.US)
        val rows = entries.map { EntryTimeRange(it, clock) }
        // New York morning, midnight, a move during an entry, then missing/unknown zones.
        assertEquals(listOf("09:00 – 10:00", "23:00 – 00:00", "01:00 – 02:00", "03:00 – 04:00"), rows.map { it.range })
        assertEquals(listOf(0L, 1L, 0L, 0L), rows.map { it.offset })
        val first = EntryTimeRange(entries.first(), ClockText.formatter(false, zone, Locale.US))
        assertEquals("9:00 AM – 10:00 AM", plain(first.range))
    }

    @Test
    fun theSettingOverridesTheDeviceAndAutomaticFollowsIt() {
        val expected = mapOf(
            (ClockFormat.Automatic to false) to "3:05 PM",
            (ClockFormat.Automatic to true) to "15:05",
            (ClockFormat.TwelveHour to false) to "3:05 PM",
            (ClockFormat.TwelveHour to true) to "3:05 PM",
            (ClockFormat.TwentyFourHour to false) to "15:05",
            (ClockFormat.TwentyFourHour to true) to "15:05",
        )
        for ((case, text) in expected) {
            val (format, deviceIs24Hour) = case
            assertEquals("$format, device 24-hour: $deviceIs24Hour", text, time(format.is24Hour(deviceIs24Hour)))
        }
    }

    @Test
    fun aLocaleKeepsItsOwnWayOfWritingTheClockItIsOn() {
        assertEquals("15:05", time(true, Locale.GERMANY))
        assertEquals("15.05", time(true, Locale.forLanguageTag("fi-FI")))
        // The other clock than the locale's own, which `FormatStyle.SHORT` can't write.
        assertTrue(time(false, Locale.GERMANY).startsWith("3:05 "))
        // A quoted "h" in a pattern is text, not an hour field.
        assertEquals("15 h 05", time(true, Locale.CANADA_FRENCH))
    }

    @Test
    fun hourLabels() {
        assertEquals("12 AM", ClockText.hour(0, is24Hour = false, Locale.US))
        assertEquals("12 PM", ClockText.hour(12, is24Hour = false, Locale.US))
        assertEquals("3 PM", ClockText.hour(15, is24Hour = false, Locale.US))
        assertEquals("00:00", ClockText.hour(0, is24Hour = true, Locale.US))
        assertEquals("15:00", ClockText.hour(15, is24Hour = true, Locale.US))
    }

    @Test
    fun theSuspensionNoticeFollowsTheClock() {
        assertEquals("Jan 5, 2027, 3:05 PM", plain(ClockText.dateAndTime(afternoon, false, utc, Locale.US)))
        assertEquals("Jan 5, 2027, 15:05", ClockText.dateAndTime(afternoon, true, utc, Locale.US))

        ApiError.is24HourClock = { true }
        val notice = ApiError.AccountSuspended(afternoon).userMessage
        assertEquals("This account is suspended until ${ClockText.dateAndTime(afternoon, true)}.", notice)
    }

    // The store

    @Test
    fun aRefreshTakesTheClockAndRemembersItForTheNextLaunch() = runTest {
        transport.respond("user/settings", settingsJson("\"24_hour\""))
        val store = AccountSettingsStore(prefs)
        assertEquals(ClockFormat.Automatic, store.clockFormat)
        assertEquals("sean@example.com", store.refresh(client())?.email)
        assertEquals(ClockFormat.TwentyFourHour, store.clockFormat)
        assertEquals(ClockFormat.TwentyFourHour, AccountSettingsStore(prefs).clockFormat)
    }

    @Test
    fun aFailedReadKeepsTheLastKnownClock() = runTest {
        transport.respond("user/settings", settingsJson("\"12_hour\""))
        transport.respond("user/settings", "nope", status = 500)
        val store = AccountSettingsStore(prefs)
        store.refresh(client())
        assertNull(store.refresh(client()))
        assertEquals(ClockFormat.TwelveHour, store.clockFormat)
    }

    @Test
    fun anOvertakenReadCannotPutBackAnOlderClock() = runTest(UnconfinedTestDispatcher()) {
        val slow = HeldTransport()
        val store = AccountSettingsStore(prefs)
        val first = launch { store.refresh(client(slow)) }
        transport.respond("user/settings", settingsJson("\"24_hour\""))
        store.refresh(client())
        slow.answer.complete(settingsJson("\"12_hour\""))
        first.join()
        assertEquals(ClockFormat.TwentyFourHour, store.clockFormat)
    }

    @Test
    fun signingOutForgetsTheClockEvenWithAReadStillUnderWay() = runTest(UnconfinedTestDispatcher()) {
        transport.respond("user/settings", settingsJson("\"24_hour\""))
        val store = AccountSettingsStore(prefs)
        store.refresh(client())
        val slow = HeldTransport()
        val read = launch { store.refresh(client(slow)) }
        store.clear()
        slow.answer.complete(settingsJson("\"24_hour\""))
        read.join()
        assertEquals(ClockFormat.Automatic, store.clockFormat)
        assertEquals(ClockFormat.Automatic, AccountSettingsStore(prefs).clockFormat)
    }

    // What is already on screen

    /** Screens read the store as snapshot state, so a change re-runs whatever drew a time from it. */
    @Test
    @OptIn(ExperimentalCoroutinesApi::class)
    fun textAlreadyDrawnIsDrawnAgainWhenTheClockChanges() = runTest(UnconfinedTestDispatcher()) {
        transport.respond("user/settings", settingsJson("\"24_hour\""))
        transport.respond("user/settings", settingsJson("\"12_hour\""))
        val store = AccountSettingsStore(prefs)
        val drawn = mutableListOf<String>()
        val screen = launch { snapshotFlow { time(store.clockFormat.is24Hour(deviceIs24Hour = false)) }.toList(drawn) }
        repeat(2) {
            store.refresh(client())
            Snapshot.sendApplyNotifications()
            testScheduler.advanceUntilIdle()
        }
        screen.cancel()
        assertEquals(listOf("3:05 PM", "15:05", "3:05 PM"), drawn)
    }

    /** `DateTimeField` moves an open picker to the other clock this way; the time picked so far has to survive it. */
    @Test
    @OptIn(ExperimentalMaterial3Api::class)
    fun anOpenPickerKeepsItsTimeWhenTheClockChanges() {
        val state = TimePickerState(initialHour = 15, initialMinute = 5, is24Hour = true)
        for (is24Hour in listOf(false, true)) {
            state.is24hour = is24Hour
            assertEquals(15 to 5, state.hour to state.minute)
        }
    }

    /** Answers only when told to. */
    private class HeldTransport : HttpTransport {
        val answer = CompletableDeferred<String>()
        override suspend fun execute(request: HttpRequest) = HttpResponse(200, answer.await().toByteArray())
    }
}
