package net.timehex.app

import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import net.timehex.app.api.ApiClient
import net.timehex.app.api.ApiEnvironment
import net.timehex.app.api.ApiError
import net.timehex.app.api.HttpRequest
import net.timehex.app.api.HttpResponse
import net.timehex.app.api.HttpTransport
import net.timehex.app.api.RetryPolicy
import net.timehex.app.api.TimeHexJson
import net.timehex.app.model.CurrentFlow
import net.timehex.app.model.Entry
import net.timehex.app.model.EntryTag
import net.timehex.app.model.Tag
import net.timehex.app.net.ConnectivityReporting
import net.timehex.app.sync.BucketRecents
import net.timehex.app.sync.FlowActions
import net.timehex.app.sync.TrackingSnapshot
import net.timehex.app.sync.TrackingSnapshotLoader
import net.timehex.app.sync.TrackingSnapshotStore
import net.timehex.app.sync.TrackingSurfaces
import net.timehex.app.sync.TrackingSync
import net.timehex.app.tracking.EntryDraft
import net.timehex.app.tracking.TrackingStore
import net.timehex.app.ui.track.pruneDeletedTags
import net.timehex.app.work.RequestedRefreshPacing
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

class TrackingSnapshotLoaderTest {
    @Test
    fun aFailedReportStillHandsOverAFlowThatAnswersLater() = runTest {
        val routes = FakeTransport()
        routes.respond("flow/current", """{"Id":null,"StartTime":null,"IsRunning":false,"Tags":[]}""")
        routes.respond("bucket/all", "[]")
        // goal/progress has no route, so it fails at once, while the flow is still on its way.
        val transport = object : HttpTransport {
            override suspend fun execute(request: HttpRequest): HttpResponse {
                if (request.path == "flow/current") delay(1_000)
                return routes.execute(request)
            }
        }
        val api = ApiClient(ApiEnvironment.Custom("https://timehex.example.com"), transport, RetryPolicy.None, tokenProvider = { "token" })
        var partial: CurrentFlow? = null
        try {
            TrackingSnapshotLoader(api, BucketRecents(FakeSharedPreferences())).fetch { partial = it }
            fail("A failed goals request should fail the snapshot")
        } catch (_: ApiError) {
        }
        assertNotNull("The stopped flow should still reach the surfaces", partial)
        assertEquals(false, partial?.isRunning)
    }
}

class TrackingSyncTest {
    private val prefs = FakeSharedPreferences()
    private var owner: String? = "https://timehex.example.com#1"
    private val store = TrackingSnapshotStore(prefs) { owner }
    private val surfaces = object : TrackingSurfaces {
        override suspend fun showFlow(flow: TrackingSnapshot.Flow?) = Unit
        override suspend fun reloadWidgets() = Unit
    }
    private val sync = TrackingSync(store, BucketRecents(prefs), surfaces)

    @Test
    fun aRefusedTokenReadsAsSignedOutUntilTheNextSignIn() = runTest {
        assertTrue(sync.credentialRejected(store.claim()))
        assertTrue(store.isRejected)
        // A new sign-in is a new key, so a new owner.
        owner = "https://timehex.example.com#2"
        assertFalse(store.isRejected)
        owner = "https://timehex.example.com#1"
        sync.signOut()
        assertFalse(store.isRejected)
    }

    @Test
    fun aConfirmedStopTakesTheTimerDownWhenTheRefreshFails() = runTest {
        val shown = mutableListOf<TrackingSnapshot.Flow?>()
        val recording = object : TrackingSurfaces {
            override suspend fun showFlow(flow: TrackingSnapshot.Flow?) {
                shown += flow
            }
            override suspend fun reloadWidgets() = Unit
        }
        val sync = TrackingSync(store, BucketRecents(prefs), recording)
        val running = """{"Id":7,"StartTime":1798300000,"IsRunning":true,"TimeBucketName":"Reading","Tags":[]}"""
        sync.publishFlow(TrackingSnapshot.Flow.of(TimeHexJson.decodeFromString<CurrentFlow>(running)))
        val routes = FakeTransport()
        routes.respond("flow/current", running)
        // The network goes once the stop is confirmed: every later read fails.
        routes.respond("flow/current", "{}", status = 503)
        routes.respond("flow/stop", """{"Success":true,"Message":"","ResponseObject":null}""")
        val api = ApiClient(ApiEnvironment.Custom("https://timehex.example.com"), routes, RetryPolicy.None, tokenProvider = { "token" })

        val outcome = FlowActions(sync, BucketRecents(prefs)) { api }.stop()

        assertTrue(outcome.succeeded)
        assertNull(store.load()?.flow)
        assertNull(shown.last())
    }

    @Test
    fun anInAppStopTakesTheTimerDownWhenTheRefreshFails() = runTest {
        val shown = mutableListOf<TrackingSnapshot.Flow?>()
        val recording = object : TrackingSurfaces {
            override suspend fun showFlow(flow: TrackingSnapshot.Flow?) {
                shown += flow
            }
            override suspend fun reloadWidgets() = Unit
        }
        val sync = TrackingSync(store, BucketRecents(prefs), recording)
        val routes = FakeTransport()
        routes.respond("flow/current", """{"Id":7,"StartTime":1798300000,"IsRunning":true,"TimeBucketName":"Reading","Tags":[]}""")
        // The network goes once the stop is confirmed: the refresh's flow read fails.
        routes.respond("flow/current", "{}", status = 503)
        routes.respond("entry/today", "[]")
        routes.respond("bucket/all", "[]")
        routes.respond("tag/all", "[]")
        routes.respond("flow/stop", """{"Success":true,"Message":"","ResponseObject":null}""")
        val api = ApiClient(ApiEnvironment.Custom("https://timehex.example.com"), routes, RetryPolicy.None, tokenProvider = { "token" })
        val online = object : ConnectivityReporting {
            override val isOnline = true
        }
        val tracking = TrackingStore(api, online, BucketRecents(prefs), sync)
        tracking.load()
        assertTrue(tracking.flow.isRunning)
        assertNotNull(store.load()?.flow)

        tracking.stopFlow()

        assertNull(tracking.actionError)
        assertNotNull(tracking.loadError)
        assertFalse(tracking.flow.isRunning)
        assertNull(store.load()?.flow)
        assertNull(shown.last())
    }

    @Test
    fun aTrackLoadShowsTheSwitchedFlowWhenTodaysEntriesFail() = runTest {
        val shown = mutableListOf<TrackingSnapshot.Flow?>()
        val recording = object : TrackingSurfaces {
            override suspend fun showFlow(flow: TrackingSnapshot.Flow?) {
                shown += flow
            }
            override suspend fun reloadWidgets() = Unit
        }
        val sync = TrackingSync(store, BucketRecents(prefs), recording)
        val routes = FakeTransport()
        routes.respond("flow/current", """{"Id":7,"StartTime":1798300000,"IsRunning":true,"TimeBucketName":"Reading","Tags":[]}""")
        // Switched to Work on another device; the next read of today's entries fails.
        routes.respond("flow/current", """{"Id":8,"StartTime":1798303600,"IsRunning":true,"TimeBucketName":"Work","Tags":[]}""")
        routes.respond("entry/today", "[]")
        routes.respond("entry/today", "{}", status = 503)
        routes.respond("bucket/all", "[]")
        routes.respond("tag/all", "[]")
        val api = ApiClient(ApiEnvironment.Custom("https://timehex.example.com"), routes, RetryPolicy.None, tokenProvider = { "token" })
        val online = object : ConnectivityReporting {
            override val isOnline = true
        }
        val tracking = TrackingStore(api, online, BucketRecents(prefs), sync)
        tracking.load()

        tracking.refresh()

        assertNotNull(tracking.loadError)
        assertEquals("Work", tracking.flow.timeBucketName)
        assertEquals(8, store.load()?.flow?.id)
        assertEquals(8, shown.last()?.id)
    }

    @Test
    fun aTrackLoadShowsTheFlowWhenTheCatalogFails() = runTest {
        val shown = mutableListOf<TrackingSnapshot.Flow?>()
        val recording = object : TrackingSurfaces {
            override suspend fun showFlow(flow: TrackingSnapshot.Flow?) {
                shown += flow
            }
            override suspend fun reloadWidgets() = Unit
        }
        val sync = TrackingSync(store, BucketRecents(prefs), recording)
        val routes = FakeTransport()
        routes.respond("flow/current", """{"Id":8,"StartTime":1798303600,"IsRunning":true,"TimeBucketName":"Work","Tags":[]}""")
        routes.respond("entry/today", "[]")
        routes.respond("bucket/all", "[]")
        routes.respond("tag/all", "{}", status = 503)
        val api = ApiClient(ApiEnvironment.Custom("https://timehex.example.com"), routes, RetryPolicy.None, tokenProvider = { "token" })
        val online = object : ConnectivityReporting {
            override val isOnline = true
        }
        val tracking = TrackingStore(api, online, BucketRecents(prefs), sync)

        tracking.load()

        assertNotNull(tracking.loadError)
        assertEquals("Work", tracking.flow.timeBucketName)
        assertEquals(8, store.load()?.flow?.id)
        assertEquals(8, shown.last()?.id)
    }

    @Test
    fun aTrackLoadKeepsTheCatalogWhenTheFlowFails() = runTest {
        val routes = FakeTransport()
        routes.respond("flow/current", "{}", status = 503)
        routes.respond("entry/today", "[]")
        routes.respond("bucket/all", """[{"Id":3,"Name":"Reading","Code":"READ","Color":"#3B82F6"}]""")
        routes.respond("tag/all", "[]")
        val api = ApiClient(ApiEnvironment.Custom("https://timehex.example.com"), routes, RetryPolicy.None, tokenProvider = { "token" })
        val online = object : ConnectivityReporting {
            override val isOnline = true
        }
        val tracking = TrackingStore(api, online, BucketRecents(prefs), TrackingSync(store, BucketRecents(prefs), surfaces))

        tracking.load()

        assertNotNull(tracking.loadError)
        assertEquals(listOf(3), tracking.buckets.map { it.id })
        assertFalse(tracking.hasLoaded)
    }

    @Test
    fun aReloadThatDidntReadTheCatalogLeavesItStaleForThePickers() = runTest {
        val routes = FakeTransport()
        routes.respond("flow/current", "{}")
        routes.respond("entry/today", "[]")
        routes.respond("bucket/all", "[]")
        routes.respond("tag/all", """[{"Id":1,"Name":"Deep","Code":"DEEP","Color":"#3B82F6"}]""")
        routes.respond("tag/all", "{}", status = 503)
        var slowTags = false
        val transport = object : HttpTransport {
            override suspend fun execute(request: HttpRequest): HttpResponse {
                if (slowTags && request.path == "tag/all") delay(5_000)
                return routes.execute(request)
            }
        }
        val api = ApiClient(ApiEnvironment.Custom("https://timehex.example.com"), transport, RetryPolicy.None, tokenProvider = { "token" })
        val online = object : ConnectivityReporting {
            override val isOnline = true
        }
        val tracking = TrackingStore(api, online, BucketRecents(prefs), TrackingSync(store, BucketRecents(prefs), surfaces))
        tracking.load()
        assertTrue(tracking.hasLoaded)
        assertFalse(tracking.catalogStale)

        // Track's reload is cancelled, as when a picker covers Track, before the tags answer.
        slowTags = true
        val reload = launch { tracking.load() }
        advanceTimeBy(1_000)
        reload.cancel()
        reload.join()
        assertTrue(tracking.hasLoaded)
        assertTrue(tracking.catalogStale)

        // A reload whose tag read fails leaves it stale too.
        slowTags = false
        tracking.load()
        assertNotNull(tracking.loadError)
        assertTrue(tracking.catalogStale)
    }

    @Test
    fun aTrackLoadWaitingOnItsEntriesDoesntPutBackATimerStoppedMeanwhile() = runTest {
        val shown = mutableListOf<TrackingSnapshot.Flow?>()
        val recording = object : TrackingSurfaces {
            override suspend fun showFlow(flow: TrackingSnapshot.Flow?) {
                shown += flow
            }
            override suspend fun reloadWidgets() = Unit
        }
        val sync = TrackingSync(store, BucketRecents(prefs), recording)
        val routes = FakeTransport()
        routes.respond("flow/current", """{"Id":7,"StartTime":1798300000,"IsRunning":true,"TimeBucketName":"Reading","Tags":[]}""")
        routes.respond("entry/today", "[]")
        routes.respond("bucket/all", "[]")
        routes.respond("tag/all", "[]")
        // The flow answers at once; today's entries take five seconds.
        val transport = object : HttpTransport {
            override suspend fun execute(request: HttpRequest): HttpResponse {
                if (request.path == "entry/today") delay(5_000)
                return routes.execute(request)
            }
        }
        val api = ApiClient(ApiEnvironment.Custom("https://timehex.example.com"), transport, RetryPolicy.None, tokenProvider = { "token" })
        val online = object : ConnectivityReporting {
            override val isOnline = true
        }
        val tracking = TrackingStore(api, online, BucketRecents(prefs), sync)

        val load = launch { tracking.load() }
        advanceTimeBy(1_000)
        assertNotNull(store.load()?.flow)
        // Stopped from the notification while the entries are still loading.
        sync.publishFlow(null)
        advanceUntilIdle()
        load.join()

        assertNull(tracking.loadError)
        assertNull(store.load()?.flow)
        assertNull(shown.last())
    }

    @Test
    fun aRefreshWaitingOnItsReportsDoesntPutBackATimerStoppedMeanwhile() = runTest {
        val shown = mutableListOf<TrackingSnapshot.Flow?>()
        val recording = object : TrackingSurfaces {
            override suspend fun showFlow(flow: TrackingSnapshot.Flow?) {
                shown += flow
            }
            override suspend fun reloadWidgets() = Unit
        }
        val sync = TrackingSync(store, BucketRecents(prefs), recording)
        val routes = FakeTransport()
        routes.respond("flow/current", """{"Id":7,"StartTime":1798300000,"IsRunning":true,"TimeBucketName":"Reading","Tags":[]}""")
        routes.respond("goal/progress", "[]")
        routes.respond("bucket/all", "[]")
        routes.respond("composite/percentage", "null")
        // The flow answers at once; the goals take five seconds.
        val transport = object : HttpTransport {
            override suspend fun execute(request: HttpRequest): HttpResponse {
                if (request.path == "goal/progress") delay(5_000)
                return routes.execute(request)
            }
        }
        val api = ApiClient(ApiEnvironment.Custom("https://timehex.example.com"), transport, RetryPolicy.None, tokenProvider = { "token" })

        val refresh = launch { sync.refresh(api) }
        advanceTimeBy(1_000)
        assertNotNull(store.load()?.flow)
        // Stopped in the app while the goals are still loading.
        sync.publishFlow(null)
        advanceUntilIdle()
        refresh.join()

        assertNull(store.load()?.flow)
        assertNull(shown.last())
    }

    @Test
    fun aStopThatFindsNothingRunningTakesAStaleTimerDown() = runTest {
        val shown = mutableListOf<TrackingSnapshot.Flow?>()
        val recording = object : TrackingSurfaces {
            override suspend fun showFlow(flow: TrackingSnapshot.Flow?) {
                shown += flow
            }
            override suspend fun reloadWidgets() = Unit
        }
        val sync = TrackingSync(store, BucketRecents(prefs), recording)
        val running = """{"Id":7,"StartTime":1798300000,"IsRunning":true,"TimeBucketName":"Reading","Tags":[]}"""
        sync.publishFlow(TrackingSnapshot.Flow.of(TimeHexJson.decodeFromString<CurrentFlow>(running)))
        // Stopped on another device; the refresh after the read fails.
        val routes = FakeTransport()
        routes.respond("flow/current", """{"Id":null,"StartTime":null,"IsRunning":false,"Tags":[]}""")
        routes.respond("flow/current", "{}", status = 503)
        val api = ApiClient(ApiEnvironment.Custom("https://timehex.example.com"), routes, RetryPolicy.None, tokenProvider = { "token" })

        val outcome = FlowActions(sync, BucketRecents(prefs)) { api }.stop()

        assertEquals("Nothing is running.", outcome.message)
        assertNull(store.load()?.flow)
        assertNull(shown.last())
    }

    @Test
    fun anActionThatOutlivesItsSignInCantRefuseTheNextOne() = runTest {
        val routes = FakeTransport()
        routes.respond("flow/current", """{"Id":null,"StartTime":null,"IsRunning":false,"Tags":[]}""")
        listOf("goal/progress", "bucket/all", "composite/percentage").forEach { routes.respond(it, "{}", status = 401) }
        // Signed out and into another account while the action's first request was out.
        val transport = object : HttpTransport {
            override suspend fun execute(request: HttpRequest): HttpResponse {
                if (request.path == "flow/current") owner = "https://other.example.com#9"
                return routes.execute(request)
            }
        }
        val api = ApiClient(ApiEnvironment.Custom("https://timehex.example.com"), transport, RetryPolicy.None, tokenProvider = { "old-token" })
        FlowActions(sync, BucketRecents(prefs)) { api }.stop()
        assertFalse(store.isRejected)
    }
}

class TrackingStoreAdjustTest {
    private val prefs = FakeSharedPreferences()
    private val online = object : ConnectivityReporting {
        override val isOnline = true
    }
    private val reading = TimeHexJson.decodeFromString<CurrentFlow>(
        """{"Id":7,"StartTime":1798300000,"IsRunning":true,"TimeBucketId":3,"TimeBucketName":"Reading","Tags":[1]}""",
    )

    private fun routes() = FakeTransport().apply {
        respond("flow/replace", """{"Success":true,"Message":"","ResponseObject":null}""")
        respond("flow/current", """{"Id":7,"StartTime":1798300000,"IsRunning":true,"TimeBucketName":"Reading","Tags":[1,2]}""")
        respond("entry/today", "[]")
        respond("bucket/all", "[]")
        respond("tag/all", "[]")
    }

    private fun store(routes: FakeTransport) = TrackingStore(
        ApiClient(ApiEnvironment.Custom("https://timehex.example.com"), routes, RetryPolicy.None, tokenProvider = { "token" }),
        online,
        BucketRecents(prefs),
        null,
    )

    @Test
    fun anAdjustThatLeavesTheTagsAloneDoesntSendThem() = runTest {
        val routes = routes()
        // Tag 2 was added on the web while the sheet was open; only the description changed here.
        store(routes).adjustFlow(3, "Chapter 4", listOf(1), observed = reading)

        val body = routes.requests("flow/replace").single().bodyText.orEmpty()
        assertFalse(body, body.contains("newTags"))
        assertTrue(body, body.contains("\"expectedFlowId\":7"))
    }

    @Test
    fun anAdjustThatChangesTheTagsSendsTheWholeSet() = runTest {
        val routes = routes()
        store(routes).adjustFlow(3, "Chapter 4", emptyList(), observed = reading)

        val body = routes.requests("flow/replace").single().bodyText.orEmpty()
        assertTrue(body, body.contains("\"newTags\":[]"))
    }

    @Test
    fun pruningKeepsSelectionWhileCatalogIsLoadingAndDropsDeletedTagsAfterLoad() = runTest {
        val focus = Tag(id = 1, name = "Focus", code = "FOCU")
        val urgent = Tag(id = 2, name = "Urgent", code = "URGT")

        // Catalog still loading (version 0, empty list) must not wipe the selection.
        assertEquals(listOf(1, 2), pruneDeletedTags(listOf(1, 2), emptyList(), catalogVersion = 0))
        // Catalog loaded without tag 2 drops only the deleted tag.
        assertEquals(listOf(1), pruneDeletedTags(listOf(1, 2), listOf(focus), catalogVersion = 1))
        // Catalog loaded with both keeps both.
        assertEquals(listOf(1, 2), pruneDeletedTags(listOf(1, 2), listOf(focus, urgent), catalogVersion = 1))
        // Deleting the last tag leaves an empty loaded catalog and clears the selection.
        assertEquals(emptyList<Int>(), pruneDeletedTags(listOf(1), emptyList(), catalogVersion = 2))

        // TrackingStore only advances catalogVersion when the catalog actually loads.
        val routes = FakeTransport().apply {
            respond("flow/current", """{"IsRunning":false,"Tags":[]}""")
            respond("entry/today", "[]")
            respond("bucket/all", "[]")
            respond("tag/all", "{}", status = 503)
            respond("tag/all", """[{"Id":1,"Name":"Focus","Code":"FOCU"}]""")
            respond("tag/all", "[]")
        }
        val tracking = store(routes)
        assertEquals(0, tracking.catalogVersion)

        tracking.load()
        assertEquals(0, tracking.catalogVersion)

        tracking.load()
        assertEquals(1, tracking.catalogVersion)

        tracking.load()
        assertEquals(2, tracking.catalogVersion)
        assertTrue(tracking.tags.isEmpty())
    }

    @Test
    fun pruningEntryDraftUpdatesBaselineSoSavingAfterTagDeletionDoesNotConflict() {
        val focus = Tag(id = 1, name = "Focus", code = "FOCU")
        val entry = Entry(
            id = 41,
            startTime = 1_780_000_000.0,
            endTime = 1_780_003_600.0,
            description = "Before",
            timeBucketId = 3,
            tags = listOf(EntryTag(id = 1, name = "Focus", code = "FOCU"), EntryTag(id = 2, name = "Urgent", code = "URGT")),
        )

        val pruned = EntryDraft.of(entry)
            .copy(description = "After")
            .pruneDeletedTags(listOf(focus), catalogVersion = 1)

        // Description-only save omits tagIds rather than sending a stale expectedTags.
        val descEdit = pruned.edit(entry)
        assertEquals("After", descEdit.description?.value)
        assertNull(descEdit.tagIds)

        // Adding another tag sends the pruned baseline [1] as expectedTags.
        val tagEdit = pruned.copy(tagIds = listOf(1, 3)).edit(entry)
        assertEquals(listOf(1, 3), tagEdit.tagIds?.value)
        assertEquals(listOf(1), tagEdit.tagIds?.expected)
    }
}

class RequestedRefreshPacingTest {
    private val pacing = RequestedRefreshPacing(FakeSharedPreferences())

    @Test
    fun oneRequestAWindowReadsAtOnceAndTheRestWaitForItsEnd() {
        assertEquals(0, pacing.delayFor(100_000))
        assertEquals(7_000, pacing.delayFor(103_000))
        assertEquals(1_000, pacing.delayFor(109_000))
        // The window has passed: the next request reads at once and opens a new one.
        assertEquals(0, pacing.delayFor(110_000))
        assertEquals(9_999, pacing.delayFor(110_001))
    }

    @Test
    fun aClockSetBackStartsANewWindow() {
        assertEquals(0, pacing.delayFor(100_000))
        assertEquals(0, pacing.delayFor(50_000))
    }
}
