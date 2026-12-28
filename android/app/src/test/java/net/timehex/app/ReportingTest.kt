package net.timehex.app

import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import net.timehex.app.api.ApiClient
import net.timehex.app.api.ApiEnvironment
import net.timehex.app.api.HttpRequest
import net.timehex.app.api.HttpResponse
import net.timehex.app.api.HttpTransport
import net.timehex.app.api.RetryPolicy
import net.timehex.app.net.ConnectivityReporting
import org.junit.Assert.assertTrue
import net.timehex.app.ui.CatalogRevision
import net.timehex.app.manage.BucketManagementStore
import net.timehex.app.reporting.GoalProgressStore
import net.timehex.app.reporting.HistoryStore
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test
import java.time.ZoneId

class ReportingStoresTest {
    private val online = object : ConnectivityReporting {
        override val isOnline = true
    }

    private fun client(transport: HttpTransport) =
        ApiClient(ApiEnvironment.Custom("https://timehex.example.com"), transport, RetryPolicy.None, tokenProvider = { "token" })

    @Test
    fun aMonthChangeLeftBeforeItLoadedLoadsOnTheNextVisit() = runTest {
        var hang = false
        val starts = mutableListOf<String>()
        val transport = HttpTransport { request: HttpRequest ->
            starts += request.url.substringAfter("startDate=").substringBefore("&")
            if (hang) awaitCancellation()
            HttpResponse(200, "[]".toByteArray())
        }
        val zone = ZoneId.of("America/New_York")
        val store = HistoryStore(client(transport), online, zone)
        store.loadIfNeeded(trackingRevision = 1, zone = zone)
        assertEquals(1, starts.size)

        // Previous month, then the tab goes away before the month answers.
        hang = true
        val visit = launch { store.showMonth(-1) }
        runCurrent()
        visit.cancel()
        assertEquals(2, starts.size)

        hang = false
        store.loadIfNeeded(trackingRevision = 1, zone = zone)
        assertEquals(3, starts.size)
        assertEquals(starts[1], starts[2])
    }

    @Test
    fun aMonthThatHasntLoadedShowsNoAverage() = runTest {
        var fail = false
        val fullDays = List(42) { """{"totalPercentage":100}""" }.joinToString(",", "[", "]")
        val transport = HttpTransport { _: HttpRequest ->
            if (fail) HttpResponse(503, "{}".toByteArray()) else HttpResponse(200, fullDays.toByteArray())
        }
        val zone = ZoneId.of("America/New_York")
        val store = HistoryStore(client(transport), online, zone)
        store.load()
        // A month whose grid opens with the last days of the month before.
        while (store.gridDays.first().month == store.month.month) store.showMonth(-1)
        assertEquals(100.0, store.averagePercentage!!, 0.0)

        // Offline, back a month: the grid still holds those few days from the last load.
        fail = true
        store.showMonth(-1)

        assertNotNull(store.loadError)
        assertNull(store.averagePercentage)
    }

    @Test
    fun aZoneChangeLeftBeforeItLoadedLoadsOnTheNextVisit() = runTest {
        var hang = false
        var requests = 0
        val transport = HttpTransport { _: HttpRequest ->
            requests += 1
            if (hang) awaitCancellation()
            HttpResponse(200, "[]".toByteArray())
        }
        val newYork = ZoneId.of("America/New_York")
        val losAngeles = ZoneId.of("America/Los_Angeles")
        val store = HistoryStore(client(transport), online, newYork)
        store.loadIfNeeded(trackingRevision = 1, zone = newYork)
        assertEquals(1, requests)

        // The account adopts another zone; the tab goes away before the grid reloads.
        hang = true
        val visit = launch { store.loadIfNeeded(trackingRevision = 1, zone = losAngeles) }
        runCurrent()
        visit.cancel()
        assertEquals(2, requests)

        hang = false
        store.loadIfNeeded(trackingRevision = 1, zone = losAngeles)
        assertEquals(3, requests)
    }

    @Test
    fun goalsAndThePercentageChangeTogether() = runTest {
        var round = 0
        val focus = """[{"GoalId":1,"Name":"Focus","Code":"FOCU","Status":"complete","Min":3600,"Duration":5400}]"""
        val transport = HttpTransport { request: HttpRequest ->
            if (request.path == "goal/progress") {
                HttpResponse(200, (if (round == 0) focus else "[]").toByteArray())
            } else {
                // The percentage answers after the goals, as a slower request would.
                delay(100)
                if (round == 0) HttpResponse(200, """{"percentage":50}""".toByteArray()) else HttpResponse(500, "{}".toByteArray())
            }
        }
        val store = GoalProgressStore(client(transport), online, sync = null)

        store.load()
        assertEquals(1, store.goals.size)
        assertEquals(50.0, store.dayPercentage!!, 0.0)

        // The goals answer, the percentage doesn't: the screen keeps the pair it had.
        round = 1
        store.load()
        assertNotNull(store.loadError)
        assertEquals(1, store.goals.size)
        assertEquals(50.0, store.dayPercentage!!, 0.0)
    }
}

class BucketManagementStoreTest {
    @Test
    fun erasingABucketKnowsAboutItsRunningTimer() = runTest {
        val transport = FakeTransport()
        transport.respond("bucket/all", "[]")
        transport.respond("bucket/alldeleted", """[{"Id":5,"Name":"Reading","Code":"READ","Deleted":true}]""")
        transport.respond("bucket/deleteimpact/5", """{"EntryCount":0,"HasRunningTimer":true}""")
        val api = ApiClient(ApiEnvironment.Custom("https://timehex.example.com"), transport, RetryPolicy.None, tokenProvider = { "token" })
        val store = BucketManagementStore(api, object : ConnectivityReporting {
            override val isOnline = true
        }, CatalogRevision())
        store.load()

        assertTrue(store.prepareErase(5))
        // No entries, but the warning must still say the running timer goes with it.
        assertEquals(0, store.deleteImpacts.getValue(5).entryCount)
        assertTrue(store.deleteImpacts.getValue(5).hasRunningTimer)
    }
}
