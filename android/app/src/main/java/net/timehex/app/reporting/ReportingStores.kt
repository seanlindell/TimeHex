package net.timehex.app.reporting

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import net.timehex.app.api.ApiClient
import net.timehex.app.api.ApiError
import net.timehex.app.api.TransportFailure
import net.timehex.app.api.dayComposite
import net.timehex.app.api.dayRecords
import net.timehex.app.api.entries
import net.timehex.app.api.goalProgress
import net.timehex.app.api.hourlyHeatmap
import net.timehex.app.api.todayPercentage
import net.timehex.app.model.DayComposite
import net.timehex.app.model.DayRecord
import net.timehex.app.model.Entry
import net.timehex.app.model.GoalProgress
import net.timehex.app.model.HourlyHeatmap
import net.timehex.app.net.ConnectivityReporting
import net.timehex.app.sync.TrackingSync
import net.timehex.app.time.DayBoundary
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZoneOffset

/** Runs a load, keeping what's on screen when it fails. */
private suspend fun captureLoad(onError: (ApiError) -> Unit, block: suspend () -> Unit) {
    try {
        block()
    } catch (cancelled: CancellationException) {
        throw cancelled
    } catch (error: ApiError) {
        onError(error)
    } catch (_: Exception) {
        onError(ApiError.Transport(TransportFailure.Unknown))
    }
}

/** Today's goals (`goal/progress`, which includes the running flow) and the overall percentage. */
class GoalProgressStore(
    private val client: ApiClient,
    private val connectivity: ConnectivityReporting,
    private val sync: TrackingSync?,
) {
    var goals by mutableStateOf<List<GoalProgress>>(emptyList())
        private set
    var dayPercentage by mutableStateOf<Double?>(null)
        private set
    var hasLoaded by mutableStateOf(false)
        private set
    var loadError by mutableStateOf<ApiError?>(null)
        private set

    val isOffline: Boolean get() = !connectivity.isOnline || loadError?.isOffline == true
    val metCount: Int get() = goals.count { it.status.isMet }

    suspend fun load() {
        val claim = sync?.snapshots?.claim()
        captureLoad({ loadError = it }) {
            coroutineScope {
                val goalsRequest = async { client.goalProgress() }
                val percentageRequest = async { client.todayPercentage() }
                // Both or neither: fresh goals beside an old percentage would disagree.
                val loadedGoals = goalsRequest.await()
                val loadedPercentage = percentageRequest.await()
                goals = loadedGoals
                dayPercentage = loadedPercentage
            }
            loadError = null
            hasLoaded = true
            sync?.publishGoals(goals, dayPercentage, claim)
        }
    }
}

/**
 * The month calendar's day records and the lazily loaded hourly heatmap. The
 * month is a `LocalDate` on the 1st, in the account's zone.
 */
class HistoryStore(
    private val client: ApiClient,
    private val connectivity: ConnectivityReporting,
    zone: ZoneId,
) {
    var zone by mutableStateOf(zone)
        private set
    var month by mutableStateOf(LocalDate.now(zone).withDayOfMonth(1))
        private set
    var records by mutableStateOf<Map<String, DayRecord>>(emptyMap())
        private set
    var heatmap by mutableStateOf<HourlyHeatmap?>(null)
        private set
    var heatmapFailed by mutableStateOf(false)
        private set
    var isLoading by mutableStateOf(false)
        private set
    var isLoadingHeatmap by mutableStateOf(false)
        private set
    var hasLoaded by mutableStateOf(false)
        private set
    var loadError by mutableStateOf<ApiError?>(null)
        private set

    private var loadGeneration = 0
    private var heatmapGeneration = 0
    private var requestedTrackingRevision: Int? = null
    private var loadedTrackingRevision: Int? = null
    /** The month `records` were loaded for; a month change the tab left before it loaded doesn't match. */
    private var loadedMonth: LocalDate? = null

    val isOffline: Boolean get() = !connectivity.isOnline || loadError?.isOffline == true
    val dayBoundary: DayBoundary get() = DayBoundary(zone)
    val gridDays: List<LocalDate> get() = dayBoundary.monthGridDays(month)

    fun record(day: LocalDate): DayRecord? = records[dayBoundary.dayKey(day)]

    /**
     * The mean of the month's days that have a percentage; padding days don't
     * count. None until the month itself has loaded: the last month's grid
     * holds a few of its days, which alone would make a misleading average.
     */
    val averagePercentage: Double?
        get() {
            if (loadedMonth != month) return null
            val values = gridDays.filter { it.month == month.month && it.year == month.year }
                .mapNotNull { record(it)?.totalPercentage }
            return if (values.isEmpty()) null else values.sum() / values.size
        }

    suspend fun showMonth(offset: Long) {
        month = month.plusMonths(offset)
        invalidateHeatmap()
        load()
    }

    suspend fun updateZone(zone: ZoneId) {
        if (zone == this.zone) return
        this.zone = zone
        records = emptyMap()
        // The grid is empty now: if this load is cancelled, the next visit must load it.
        loadedMonth = null
        invalidateHeatmap()
        load()
    }

    /**
     * Forgets which revision was loaded, so the next visible load refreshes
     * the whole grid: an override or a permanent bucket delete reaches back
     * further than today. A null revision (History not showing) waits for
     * the tab to show.
     */
    suspend fun refreshIfVisible(trackingRevision: Int?) {
        requestedTrackingRevision = null
        loadedTrackingRevision = null
        if (trackingRevision == null) return
        loadIfNeeded(trackingRevision, zone)
    }

    /** Called when the tab shows: reload only when tracking changed since the last load. */
    suspend fun loadIfNeeded(trackingRevision: Int, zone: ZoneId) {
        requestedTrackingRevision = trackingRevision
        when {
            zone != this.zone -> updateZone(zone)
            !hasLoaded || loadedMonth != month -> load()
            trackingRevision != loadedTrackingRevision -> reload()
        }
    }

    suspend fun load() {
        val loadingMonth = month
        val days = gridDays
        val first = days.firstOrNull() ?: return
        val last = days.last()
        loadGeneration += 1
        val generation = loadGeneration
        val start = dayBoundary.dayKey(first)
        val end = dayBoundary.dayKey(last)
        isLoading = true
        try {
            captureLoad({ if (generation == loadGeneration) loadError = it }) {
                val loaded = client.dayRecords(start, end)
                if (generation != loadGeneration) return@captureLoad
                // The response carries no dates: one element per day from `start`, in order.
                val labels = DayBoundary(ZoneOffset.UTC)
                val keyed = LinkedHashMap<String, DayRecord>()
                loaded.forEachIndexed { offset, record ->
                    val key = labels.key(start, offset.toLong()) ?: return@forEachIndexed
                    if (key <= end) keyed[key] = record
                }
                records = keyed
                loadError = null
                hasLoaded = true
                loadedMonth = loadingMonth
                loadedTrackingRevision = requestedTrackingRevision
            }
        } finally {
            if (generation == loadGeneration) isLoading = false
        }
    }

    suspend fun reload() {
        val wasShowingHeatmap = heatmap != null || isLoadingHeatmap || heatmapFailed
        invalidateHeatmap()
        load()
        if (wasShowingHeatmap) loadHeatmap()
    }

    suspend fun loadHeatmap() {
        if (heatmap != null || isLoadingHeatmap) return
        val start = dayBoundary.dayKey(month)
        val end = dayBoundary.dayKey(month.plusMonths(1).minusDays(1))
        heatmapGeneration += 1
        val generation = heatmapGeneration
        isLoadingHeatmap = true
        heatmapFailed = false
        try {
            val result = client.hourlyHeatmap(start, end)
            if (generation == heatmapGeneration) heatmap = result
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            if (generation == heatmapGeneration) heatmapFailed = true
        } finally {
            if (generation == heatmapGeneration) isLoadingHeatmap = false
        }
    }

    private fun invalidateHeatmap() {
        heatmapGeneration += 1
        isLoadingHeatmap = false
        heatmapFailed = false
        heatmap = null
    }
}

/** One day's composite report and its entries. */
class DayDetailStore(val dayKey: String, private val client: ApiClient, private val connectivity: ConnectivityReporting) {
    var composite by mutableStateOf(DayComposite.Empty)
        private set
    var entries by mutableStateOf<List<Entry>>(emptyList())
        private set
    var hasLoaded by mutableStateOf(false)
        private set
    var loadError by mutableStateOf<ApiError?>(null)
        private set

    val isOffline: Boolean get() = !connectivity.isOnline || loadError?.isOffline == true
    val isEmpty: Boolean get() = hasLoaded && entries.isEmpty() && composite.goalStatuses.isEmpty()

    suspend fun load() = captureLoad({ loadError = it }) {
        coroutineScope {
            val compositeRequest = async { client.dayComposite(dayKey) }
            val entriesRequest = async { client.entries(dayKey) }
            // Both or neither: fresh totals beside an old entry list would disagree.
            val loadedComposite = compositeRequest.await() ?: DayComposite.Empty
            val loadedEntries = entriesRequest.await()
            composite = loadedComposite
            entries = loadedEntries
        }
        loadError = null
        hasLoaded = true
    }
}
