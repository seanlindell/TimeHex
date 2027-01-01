package net.timehex.app.tracking

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.supervisorScope
import net.timehex.app.api.ApiClient
import net.timehex.app.api.ApiError
import net.timehex.app.api.TransportFailure
import net.timehex.app.api.addTagToFlow
import net.timehex.app.api.buckets
import net.timehex.app.api.clearFlowTags
import net.timehex.app.api.createEntry
import net.timehex.app.api.currentFlow
import net.timehex.app.api.deleteEntry
import net.timehex.app.api.editEntry
import net.timehex.app.api.replaceFlow
import net.timehex.app.api.splitEntry
import net.timehex.app.api.splitFlow
import net.timehex.app.api.startFlow
import net.timehex.app.api.stopFlow
import net.timehex.app.api.tags
import net.timehex.app.api.todayEntries
import net.timehex.app.model.Bucket
import net.timehex.app.model.CurrentFlow
import net.timehex.app.model.Entry
import net.timehex.app.model.EntryFillType
import net.timehex.app.model.Tag
import net.timehex.app.net.ConnectivityReporting
import net.timehex.app.sync.BucketOrdering
import net.timehex.app.sync.BucketRecents
import net.timehex.app.sync.TrackingSnapshot
import net.timehex.app.sync.TrackingSync
import net.timehex.app.time.DayBoundary
import java.time.Instant

/**
 * State and actions for the Track tab: the running flow, today's entries, and
 * the buckets and tags they're assigned from. One store because they move
 * together: a started flow changes today's list, a stopped one becomes an entry.
 *
 * A failed refresh never clears loaded data, which is what keeps the offline
 * state honest: the last good copy stays on screen, read-only.
 */
class TrackingStore(
    private val client: ApiClient,
    private val connectivity: ConnectivityReporting,
    private val recents: BucketRecents,
    private val sync: TrackingSync?,
) {
    var flow by mutableStateOf(CurrentFlow.Idle)
        private set
    var entries by mutableStateOf<List<Entry>>(emptyList())
        private set
    var buckets by mutableStateOf<List<Bucket>>(emptyList())
        private set
    var tags by mutableStateOf<List<Tag>>(emptyList())
        private set
    var hasLoaded by mutableStateOf(false)
        private set
    var isMutating by mutableStateOf(false)
        private set
    var loadError by mutableStateOf<ApiError?>(null)
        private set

    /** User-facing copy for a failed action, shown as a dialog; cleared on dismiss. */
    var actionError by mutableStateOf<String?>(null)

    /** Bumped after every successful mutation; History refreshes on it. */
    var changeCount by mutableIntStateOf(0)
        private set

    /** Bumped each time a fresh catalog (`buckets` and `tags`) commits from the server. */
    var catalogVersion by mutableIntStateOf(0)
        private set

    private var recentsRevision by mutableIntStateOf(0)
    private var catalogPending = true
    private var generation = 0
    private var displayedDay by mutableStateOf<Instant?>(null)

    val isOffline: Boolean get() = !connectivity.isOnline || loadError?.isOffline == true

    /** Buckets in picker order: recently started first, then the rest by name. */
    val orderedBuckets: List<Bucket>
        get() {
            recentsRevision // read so the order recomputes after a start
            return BucketOrdering.order(buckets, recents.ids)
        }

    /** The running flow's tags, expanded from its ids; unknown ids are dropped. */
    val flowTags: List<Tag>
        get() {
            val byId = tags.associateBy { it.id }
            return flow.tags.mapNotNull { byId[it] }
        }

    /**
     * The screen's clock ticks once a minute, so just after midnight it can still
     * read yesterday while `entries` are already the new day's.
     */
    fun clamped(now: Instant): Instant = maxOf(now, displayedDay ?: now)

    /**
     * Everything tracked today, including what today owns of the running flow so far.
     * The entries arrive already cut to that.
     */
    fun trackedToday(now: Instant, boundary: DayBoundary, fillType: EntryFillType): Double {
        val current = clamped(now)
        return entries.sumOf { it.ownedDuration } + flow.ownedElapsed(current, boundary.startOfDay(current), fillType)
    }

    /** End of today's latest entry: the default start for a manually added one. */
    val lastEntryEnd: Instant? get() = entries.maxOfOrNull { it.end }

    suspend fun load() = load(includingCatalog = true)

    /** A failed refresh keeps today's rows only within the same account day. */
    suspend fun loadDay(dayStart: Instant) {
        if (displayedDay != null && displayedDay != dayStart) {
            entries = emptyList()
            hasLoaded = false
        }
        displayedDay = dayStart
        load()
    }

    /**
     * True until a load has read the buckets and tags since one last asked for them: a load
     * that failed, or was cancelled with the screen that started it, leaves it true.
     */
    val catalogStale: Boolean get() = !hasLoaded || catalogPending

    suspend fun refresh() = load(includingCatalog = catalogStale)

    private suspend fun load(includingCatalog: Boolean) {
        generation += 1
        val read = generation
        if (includingCatalog) catalogPending = true
        val claim = sync?.snapshots?.claim()
        try {
            // A supervisor, so a failed read of the rest can't cancel the flow read that already answered.
            supervisorScope {
                val flowRequest = async { client.currentFlow() }
                val entriesRequest = async { client.todayEntries() }
                val bucketsRequest = if (includingCatalog) async { client.buckets() } else null
                val tagsRequest = if (includingCatalog) async { client.tags() } else null
                // The flow is shown, and handed to the notification and the widgets, as soon
                // as it answers: a slow or failed read of the catalog or today's entries mustn't
                // keep up a timer the server has stopped or switched, nor put one back afterwards.
                val flowRead = try {
                    Result.success(flowRequest.await())
                } catch (cancelled: CancellationException) {
                    throw cancelled
                } catch (error: Exception) {
                    Result.failure(error)
                }
                if (read != generation) return@supervisorScope
                flowRead.getOrNull()?.let { loadedFlow ->
                    flow = loadedFlow
                    sync?.publishFlow(TrackingSnapshot.Flow.of(loadedFlow), claim)
                }
                if (bucketsRequest != null && tagsRequest != null) {
                    val loadedBuckets = bucketsRequest.await()
                    val loadedTags = tagsRequest.await()
                    if (read != generation) return@supervisorScope
                    buckets = loadedBuckets
                    tags = loadedTags
                    catalogPending = false
                    catalogVersion += 1
                }
                // A failed flow read still lets the catalog land, so the pickers have it; then the load fails.
                flowRead.getOrThrow()
                val loadedEntries = entriesRequest.await()
                if (read != generation) return@supervisorScope
                entries = loadedEntries
                // Seeded from today so a web user still gets an ordered picker on first launch.
                recents.seedIfEmpty(loadedEntries.reversed().mapNotNull { it.timeBucketId })
                recentsRevision += 1
                loadError = null
                hasLoaded = true
                sync?.publishQuickStart(orderedBuckets, claim)
            }
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (error: ApiError) {
            if (read == generation) loadError = error
        } catch (_: Exception) {
            if (read == generation) loadError = ApiError.Transport(TransportFailure.Unknown)
        }
    }

    // Flow actions

    /** Starts tracking; a running flow is banked first, so this doubles as "switch". */
    suspend fun startFlow(bucketId: Int, description: String = "", tagIds: List<Int> = emptyList()) {
        val started = run("Couldn't start the timer.") {
            client.startFlow(bucketId, description, tagIds).outcome
        }
        if (started) recordRecent(bucketId)
    }

    /** Closes whatever runs into an entry, even one started on another device since the last refresh. */
    suspend fun stopFlow() {
        val claim = sync?.snapshots?.claim()
        run("Couldn't stop the timer.") {
            val outcome = client.stopFlow().outcome
            if (outcome.success) {
                // A confirmed stop takes the timer down now, so a refresh that fails can't leave it counting.
                generation += 1
                flow = CurrentFlow.Idle
                sync?.publishFlow(null, claim)
            }
            outcome
        }
    }

    /** Rewrites the running flow in place, guarded by the flow the sheet was opened for. */
    suspend fun adjustFlow(bucketId: Int, description: String, tagIds: List<Int>, observed: CurrentFlow? = null) {
        val opened = observed ?: flow
        val expectedFlowId = opened.id
        // Tags only when the selection changed, as the web does: resending the set the
        // sheet opened with would remove a tag added on another device meanwhile.
        val newTags = tagIds.takeUnless { it.toSet() == opened.tags.toSet() }
        val updated = run("Couldn't update the timer.") {
            // flow/replace replaces the whole tag set when given one: an empty list clears it.
            client.replaceFlow(bucketId, description, newTags, expectedFlowId = expectedFlowId).outcome
        }
        if (updated) recordRecent(bucketId)
    }

    /** Banks everything up to `splitPoint` and keeps tracking, optionally in another bucket. */
    suspend fun splitFlow(splitPoint: Instant, bucketId: Int? = null, description: String? = null, observed: CurrentFlow? = null) {
        val expectedStartTime = (observed ?: flow).startSeconds
        val split = run("Couldn't split the timer.") {
            client.splitFlow(splitPoint, bucketId, description, expectedStartTime).outcome
        }
        if (split && bucketId != null) recordRecent(bucketId)
    }

    /** Several additions commit together; a flow other than `observed` is refused. */
    suspend fun setFlowTags(tagIds: List<Int>, observed: CurrentFlow? = null) {
        if (observed != null && (!flow.isRunning || observed.id != flow.id)) {
            actionError = "The timer changed on another device, so its tags weren't changed."
            return
        }
        if (!flow.isRunning) return
        val current = (observed ?: flow).tags.toSet()
        val desired = tagIds.toSet()
        if (current == desired) return
        val expectedFlowId = flow.id
        run("Couldn't update the flow's tags.") {
            // The picker can stay open across edits elsewhere; check before every write.
            val latest = client.currentFlow()
            val bucketId = latest.timeBucketId
            if (expectedFlowId == null || !latest.isRunning || latest.id != expectedFlowId || bucketId == null ||
                latest.tags.toSet() != current
            ) {
                return@run ActionOutcome(false, "The timer or its tags changed. Check the timer and try again.")
            }
            when {
                desired.isEmpty() -> client.clearFlowTags().outcome
                desired.containsAll(current) && desired.size == current.size + 1 ->
                    client.addTagToFlow((desired - current).first()).outcome
                // Replace also writes the bucket and description: preserve remote edits.
                else -> client.replaceFlow(bucketId, latest.description, tagIds, expectedFlowId = expectedFlowId).outcome
            }
        }
    }

    // Entry actions

    suspend fun createEntry(draft: EntryDraft): ActionOutcome {
        val bucketId = draft.bucketId
        if (bucketId == null || !draft.isValid) {
            return ActionOutcome(false, draft.intervalProblem() ?: "Choose a bucket.")
        }
        val created = perform("Couldn't create the entry.") {
            client.createEntry(bucketId, draft.start, draft.end, draft.description, draft.tagIds).outcome
        }
        if (created.isUnconfirmed) {
            refresh()
            return ActionOutcome.UnconfirmedCreate
        }
        if (created.success) recordRecent(bucketId)
        return created
    }

    /** Saves `draft` over `entry` (as the editor opened it), sending only what changed. */
    suspend fun updateEntry(entry: Entry, draft: EntryDraft): ActionOutcome {
        if (draft.bucketId == null || !draft.isValid) {
            return ActionOutcome(false, draft.intervalProblem() ?: "Choose a bucket.")
        }
        val edit = draft.edit(entry)
        if (edit.isEmpty) return ActionOutcome.Ok
        return perform("Couldn't save the entry.") { client.editEntry(entry.id, edit).outcome }
    }

    suspend fun deleteEntry(id: Int): ActionOutcome = perform("Couldn't delete the entry.") { client.deleteEntry(id).outcome }

    suspend fun splitEntry(id: Int, splitPoint: Instant) {
        run("Couldn't split the entry.") { client.splitEntry(id, splitPoint).outcome }
    }

    private fun recordRecent(bucketId: Int) {
        recents.record(bucketId)
        recentsRevision += 1
    }

    private suspend fun run(fallback: String, action: suspend () -> ActionOutcome): Boolean {
        val result = perform(fallback, action)
        if (!result.success) actionError = result.message
        return result.success
    }

    /** The entry editor shows failures inline, apart from the Track dialog. */
    private suspend fun perform(fallback: String, action: suspend () -> ActionOutcome): ActionOutcome {
        if (!connectivity.isOnline) return ActionOutcome(false, ActionOutcome.OFFLINE)
        isMutating = true
        try {
            val outcome = try {
                action()
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (error: Exception) {
                return ActionOutcome.failure(error, fallback)
            }
            if (!outcome.success) {
                // A refusal is often the server knowing better (the timer was
                // stopped on the web): re-read so the screen stops showing it.
                refresh()
                return ActionOutcome(false, outcome.message.ifEmpty { fallback })
            }
            changeCount += 1
            // Re-read rather than patch: several endpoints change more than asked.
            refresh()
            return ActionOutcome.Ok
        } finally {
            isMutating = false
        }
    }
}
