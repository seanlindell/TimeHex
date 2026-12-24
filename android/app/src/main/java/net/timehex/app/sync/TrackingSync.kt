package net.timehex.app.sync

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.supervisorScope
import net.timehex.app.api.ApiClient
import net.timehex.app.api.ApiError
import net.timehex.app.api.buckets
import net.timehex.app.api.currentFlow
import net.timehex.app.api.goalProgress
import net.timehex.app.api.todayPercentage
import net.timehex.app.model.Bucket
import net.timehex.app.model.CurrentFlow
import net.timehex.app.model.GoalProgress
import java.time.Instant

/** The surfaces outside the app's own screens: the flow notification and the widgets. */
interface TrackingSurfaces {
    /** Shows, updates or removes the running-flow notification to match `flow`. */
    suspend fun showFlow(flow: TrackingSnapshot.Flow?)

    /** Redraws every widget from the stored snapshot. */
    suspend fun reloadWidgets()

    /** Whether the last refresh reached the server; widgets badge their reading when it didn't. */
    fun setOffline(offline: Boolean) {}
}

/** Fetches everything the widgets draw, in one round of parallel requests. */
class TrackingSnapshotLoader(private val client: ApiClient, private val recents: BucketRecents) {
    /**
     * Throws if the flow or goals request fails. The overall percentage is
     * best-effort: one number on one widget shouldn't cost the flow.
     *
     * Supervised, so a failed goals or buckets request can't cancel the flow
     * request: the flow is still awaited and handed to `onPartialFlow`.
     */
    suspend fun fetch(now: Instant = Instant.now(), onPartialFlow: suspend (CurrentFlow) -> Unit = {}): TrackingSnapshot =
        supervisorScope {
            val flowRequest = async { client.currentFlow() }
            val goalsRequest = async { client.goalProgress() }
            val bucketsRequest = async { client.buckets() }
            val percentageRequest = async {
                try {
                    client.todayPercentage()
                } catch (cancelled: CancellationException) {
                    throw cancelled
                } catch (_: Exception) {
                    null
                }
            }
            val flow = flowRequest.await()
            val goals: List<GoalProgress>
            val buckets: List<Bucket>
            try {
                goals = goalsRequest.await()
                buckets = bucketsRequest.await()
            } catch (error: ApiError.Unauthorized) {
                throw error
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (error: Exception) {
                // A stopped timer is still authoritative if a separate report failed.
                onPartialFlow(flow)
                throw error
            }
            TrackingSnapshot.build(
                flow = flow,
                goals = goals,
                overallPercentage = percentageRequest.await(),
                orderedBuckets = BucketOrdering.order(buckets, recents.ids),
                now = now,
            )
        }
}

/**
 * Pushes a fresh reading of the account out to every surface that isn't the
 * app's own UI. Anything that changes a flow calls this (the Track tab, a
 * widget button, the notification's Stop, a shortcut), so there is exactly one
 * description of "what happens after the flow changes".
 */
class TrackingSync(
    private val store: TrackingSnapshotStore,
    private val recents: BucketRecents,
    private val surfaces: TrackingSurfaces,
) {
    val snapshots: TrackingSnapshotStore get() = store

    /**
     * Re-reads the account and reconciles the surfaces with it. Failures are
     * swallowed: this runs after the user's action already succeeded. A
     * rejected credential clears the whole snapshot.
     */
    suspend fun refresh(client: ApiClient, claim: TrackingSnapshotStore.Claim = store.claim()): TrackingSnapshot? {
        val snapshot = try {
            TrackingSnapshotLoader(client, recents).fetch { flow -> publishFlow(TrackingSnapshot.Flow.of(flow), claim) }
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: ApiError.Unauthorized) {
            credentialRejected(claim)
            return null
        } catch (_: Exception) {
            if (store.isCurrent(claim)) surfaces.setOffline(true)
            surfaces.reloadWidgets()
            return null
        }
        return if (apply(snapshot, claim)) snapshot else null
    }

    /** Publishes a snapshot the caller already has. Nothing is published when `claim` has lapsed. */
    suspend fun apply(snapshot: TrackingSnapshot, claim: TrackingSnapshotStore.Claim? = null): Boolean {
        if (!store.save(snapshot, claim)) return false
        surfaces.setOffline(false)
        surfaces.showFlow(snapshot.flow)
        surfaces.reloadWidgets()
        return true
    }

    /** The Track tab's half: it already has the flow and the buckets. */
    suspend fun publish(flow: TrackingSnapshot.Flow?, orderedBuckets: List<Bucket>, claim: TrackingSnapshotStore.Claim? = null) {
        store.merge(TrackingSnapshot.Part.Flow, claim) {
            it.copy(
                flow = flow,
                quickStartBuckets = orderedBuckets.take(TrackingSnapshot.QUICK_START_LIMIT).map(TrackingSnapshot.QuickStartBucket::of),
            )
        } ?: return
        surfaces.setOffline(false)
        surfaces.showFlow(flow)
        surfaces.reloadWidgets()
    }

    /** A flow read on its own (the background poll). Widgets redraw only when it changed. */
    suspend fun publishFlow(flow: TrackingSnapshot.Flow?, claim: TrackingSnapshotStore.Claim? = null): Boolean {
        val changed = store.load()?.flow != flow
        store.merge(TrackingSnapshot.Part.Flow, claim) { it.copy(flow = flow) } ?: return false
        surfaces.showFlow(flow)
        if (changed) surfaces.reloadWidgets()
        return changed
    }

    /** The Goals tab's half of the same snapshot. */
    suspend fun publishGoals(goals: List<GoalProgress>, overallPercentage: Double?, claim: TrackingSnapshotStore.Claim? = null) {
        store.merge(TrackingSnapshot.Part.Goals, claim) {
            // Only overwritten when the best-effort percentage came back; a failed one shouldn't blank the ring.
            it.copy(goals = goals.map(TrackingSnapshot.Goal::of), overallPercentage = overallPercentage ?: it.overallPercentage)
        } ?: return
        surfaces.reloadWidgets()
    }

    /**
     * The server refused the stored token. Nothing these surfaces show can be
     * confirmed with it, so they're taken down rather than left ticking behind
     * an offline badge, and the widgets ask for a sign-in. The token stays:
     * clearing it is the app's job. Does nothing when `claim` has lapsed.
     */
    suspend fun credentialRejected(claim: TrackingSnapshotStore.Claim): Boolean {
        if (!store.isCurrent(claim)) return false
        store.clear()
        store.markRejected()
        surfaces.setOffline(false)
        surfaces.showFlow(null)
        surfaces.reloadWidgets()
        return true
    }

    /** Sign-out: the next person to hold the phone sees none of it. */
    suspend fun signOut() {
        store.clear()
        recents.clear()
        surfaces.setOffline(false)
        surfaces.showFlow(null)
        surfaces.reloadWidgets()
    }
}
