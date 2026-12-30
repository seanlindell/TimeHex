package net.timehex.app

import kotlinx.coroutines.test.runTest
import net.timehex.app.api.ApiClient
import net.timehex.app.api.ApiEnvironment
import net.timehex.app.api.RetryPolicy
import net.timehex.app.model.EntryFillType
import net.timehex.app.net.ConnectivityReporting
import net.timehex.app.sync.BucketRecents
import net.timehex.app.time.AccountSettingsStore
import net.timehex.app.time.DayBoundary
import net.timehex.app.tracking.TrackingStore
import org.junit.Assert.assertEquals
import org.junit.Test
import java.time.Instant
import java.time.ZoneId

/** Track's Today total counts the running timer under the account's Entry Day Ownership (#369). */
class TrackedTodayTest {
    private val prefs = FakeSharedPreferences()
    private val transport = FakeTransport()
    private val client = ApiClient(ApiEnvironment.Custom("https://timehex.example.com"), transport, RetryPolicy.None, tokenProvider = { "token" })
    private val online = object : ConnectivityReporting {
        override val isOnline = true
    }
    private val chicago = DayBoundary(ZoneId.of("America/Chicago"))
    private val midnight = Instant.parse("2026-07-02T05:00:00Z")

    /** Today's list holds one hour-long entry; the timer started at `start`. */
    private suspend fun store(start: Instant): TrackingStore {
        transport.respond("flow/current", """{"Id":7,"StartTime":${start.epochSecond},"IsRunning":true,"Tags":[]}""")
        val entryStart = midnight.epochSecond
        transport.respond("entry/today", """[{"Id":1,"StartTime":$entryStart,"EndTime":${entryStart + 3600}}]""")
        transport.respond("bucket/all", "[]")
        transport.respond("tag/all", "[]")
        return TrackingStore(client, online, BucketRecents(prefs), null).also { it.loadDay(midnight) }
    }

    @Test
    fun aTimerThatCrossedMidnightCountsWhatTodayOwns() = runTest {
        val store = store(start = midnight.minusSeconds(1800))
        val now = midnight.plusSeconds(5400)
        assertEquals(3600.0 + 7200, store.trackedToday(now, chicago, EntryFillType.EndTime), 0.0)
        assertEquals(3600.0 + 5400, store.trackedToday(now, chicago, EntryFillType.SplitTime), 0.0)
        assertEquals(3600.0, store.trackedToday(now, chicago, EntryFillType.StartTime), 0.0)

        // The screen's minute tick can still be before midnight when today's entries land.
        val lateTick = midnight.minusSeconds(20)
        assertEquals(3600.0 + 1800, store.trackedToday(lateTick, chicago, EntryFillType.EndTime), 0.0)
        assertEquals(3600.0, store.trackedToday(lateTick, chicago, EntryFillType.SplitTime), 0.0)
        assertEquals(3600.0, store.trackedToday(lateTick, chicago, EntryFillType.StartTime), 0.0)
    }

    @Test
    fun aTimerStartedTodayCountsInFullUnderEverySetting() = runTest {
        val store = store(start = midnight)
        for (fillType in EntryFillType.entries) {
            assertEquals(3600.0 + 600, store.trackedToday(midnight.plusSeconds(600), chicago, fillType), 0.0)
        }
    }

    @Test
    fun theSettingIsReadRememberedAndForgottenAtSignOut() = runTest {
        transport.respond("user/settings", """{"EntryFillType":"split_time"}""")
        transport.respond("user/settings", """{"EntryFillType":"newer_than_this_app"}""")
        transport.respond("user/settings", """{"EntryFillType":"start_time"}""")
        val settings = AccountSettingsStore(prefs)
        assertEquals(EntryFillType.EndTime, settings.entryFillType)
        for (expected in listOf(EntryFillType.SplitTime, EntryFillType.EndTime, EntryFillType.StartTime)) {
            settings.refresh(client)
            assertEquals(expected, settings.entryFillType)
            assertEquals(expected, AccountSettingsStore(prefs).entryFillType)
        }

        settings.clear()
        assertEquals(EntryFillType.EndTime, settings.entryFillType)
        assertEquals(EntryFillType.EndTime, AccountSettingsStore(prefs).entryFillType)
    }
}
