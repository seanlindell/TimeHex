package net.timehex.app.sync

import android.content.SharedPreferences
import androidx.core.content.edit
import kotlinx.serialization.Serializable
import net.timehex.app.api.TimeHexJson
import net.timehex.app.model.Bucket
import net.timehex.app.model.CurrentFlow
import net.timehex.app.model.GoalProgress
import net.timehex.app.model.GoalStatusValue
import java.time.Instant

/**
 * The last known state of the account, small enough to keep in preferences.
 *
 * A **cache, not a source of truth**: widgets try the API first and fall back
 * to this, so a refresh with no network draws the last reading with a
 * timestamp instead of an empty box. Its own flat shape, so the cache format
 * isn't tied to the server's.
 */
@Serializable
data class TrackingSnapshot(
    val flow: Flow? = null,
    val goals: List<Goal> = emptyList(),
    /** Today's overall completion (`composite/percentage`), 0–100, can overrun either way. */
    val overallPercentage: Double? = null,
    /** Buckets offered as quick-start buttons, already in picker order. */
    val quickStartBuckets: List<QuickStartBucket> = emptyList(),
    /** When the app last confirmed *anything* with the server (epoch millis). */
    val capturedAtMillis: Long = 0,
    val flowCapturedAtMillis: Long? = null,
    val goalsCapturedAtMillis: Long? = null,
) {
    enum class Part { Flow, Goals }

    @Serializable
    data class Flow(
        /** The server's flow id: kept by an edit in place, new after a switch or a split. */
        val id: Int? = null,
        val bucketId: Int? = null,
        val bucketName: String,
        val colorHex: String? = null,
        val description: String? = null,
        val startedAtMillis: Long,
    ) {
        val startedAt: Instant get() = Instant.ofEpochMilli(startedAtMillis)

        companion object {
            /** Null unless something runs *and* the server said when it started. */
            fun of(flow: CurrentFlow): Flow? {
                val started = flow.startInstant
                if (!flow.isRunning || started == null) return null
                return Flow(
                    id = flow.id,
                    bucketId = flow.timeBucketId,
                    bucketName = flow.timeBucketName ?: "Tracking",
                    colorHex = flow.timeBucketColor,
                    description = flow.description?.takeIf { it.isNotEmpty() },
                    startedAtMillis = started.toEpochMilli(),
                )
            }
        }
    }

    @Serializable
    data class Goal(
        val id: Int,
        val name: String,
        val code: String,
        val colorHex: String,
        val status: GoalStatusValue,
        val fractionOfMinimum: Double? = null,
        val formattedDuration: String,
    ) {
        /** A met maximum-only goal has no minimum fraction but still fills the bar. */
        val barFraction: Double
            get() = if (status.isMet || status == GoalStatusValue.Over) 1.0 else fractionOfMinimum ?: 0.0

        companion object {
            fun of(progress: GoalProgress) = Goal(
                id = progress.goalId,
                name = progress.name,
                code = progress.code,
                colorHex = progress.color,
                status = progress.status,
                fractionOfMinimum = progress.fractionOfMinimum,
                formattedDuration = progress.formattedDuration,
            )
        }
    }

    @Serializable
    data class QuickStartBucket(val id: Int, val name: String, val code: String, val colorHex: String) {
        companion object {
            fun of(bucket: Bucket) = QuickStartBucket(bucket.id, bucket.name, bucket.code, bucket.color)
        }
    }

    val displayPercentage: Double? get() = if (goals.isEmpty()) null else overallPercentage

    fun capturedAt(part: Part): Long = when (part) {
        Part.Flow -> flowCapturedAtMillis ?: capturedAtMillis
        Part.Goals -> goalsCapturedAtMillis ?: capturedAtMillis
    }

    /** When `part` was captured, or null for a snapshot that never was. */
    fun cacheDate(part: Part): Instant? = capturedAt(part).takeIf { it > 0 }?.let(Instant::ofEpochMilli)

    /** Old enough that a widget should say so rather than present it as current. */
    fun isStale(part: Part, now: Instant = Instant.now(), toleranceMillis: Long = 60 * 60 * 1000L): Boolean =
        now.toEpochMilli() - capturedAt(part) > toleranceMillis

    companion object {
        val Empty = TrackingSnapshot()
        const val QUICK_START_LIMIT = 4

        fun build(
            flow: CurrentFlow,
            goals: List<GoalProgress>,
            overallPercentage: Double?,
            orderedBuckets: List<Bucket>,
            now: Instant = Instant.now(),
        ): TrackingSnapshot {
            val at = now.toEpochMilli()
            return TrackingSnapshot(
                flow = Flow.of(flow),
                goals = goals.map(Goal::of),
                overallPercentage = overallPercentage,
                quickStartBuckets = orderedBuckets.take(QUICK_START_LIMIT).map(QuickStartBucket::of),
                capturedAtMillis = at,
                flowCapturedAtMillis = at,
                goalsCapturedAtMillis = at,
            )
        }
    }
}

/**
 * Reads and writes the snapshot, filed under the sign-in that wrote it.
 *
 * Sign-out clears it, but a read started before sign-out (a widget update, a
 * notification action, a tab's load) can finish afterwards and would write
 * the old account's data back. So a writer takes a [Claim] *before* its
 * network read and hands it to the write; a write whose claim has lapsed is
 * dropped.
 */
class TrackingSnapshotStore(
    private val prefs: SharedPreferences,
    private val currentOwner: () -> String?,
) {
    /** Who the cache belonged to when a read started. Opaque on purpose. */
    @ConsistentCopyVisibility
    data class Claim internal constructor(internal val owner: String?)

    fun claim() = Claim(currentOwner())

    fun isCurrent(claim: Claim) = claim.owner == currentOwner()

    @Synchronized
    fun load(): TrackingSnapshot? {
        val json = prefs.getString(KEY, null) ?: return null
        val owner = prefs.getString(OWNER_KEY, null)
        if (owner != currentOwner()) return null
        return runCatching { TimeHexJson.decodeFromString(TrackingSnapshot.serializer(), json) }.getOrNull()
    }

    /** False when the write was dropped because the sign-in changed. */
    @Synchronized
    fun save(snapshot: TrackingSnapshot, claim: Claim? = null): Boolean {
        val owner = currentOwner()
        if (claim != null && claim.owner != owner) return false
        prefs.edit(commit = true) {
            putString(KEY, TimeHexJson.encodeToString(TrackingSnapshot.serializer(), snapshot))
            if (owner != null) putString(OWNER_KEY, owner) else remove(OWNER_KEY)
        }
        return true
    }

    /**
     * Updates one part, keeping the rest: the app refreshes the flow and the
     * goals on different screens. Only `part`'s stamp moves (plus the overall
     * one), so a widget's "may be out of date" hint is about what it draws.
     */
    @Synchronized
    fun merge(
        part: TrackingSnapshot.Part,
        claim: Claim? = null,
        now: Instant = Instant.now(),
        transform: (TrackingSnapshot) -> TrackingSnapshot,
    ): TrackingSnapshot? {
        if (claim != null && !isCurrent(claim)) return null
        val stored = load()
        val base = stored?.copy(
            flowCapturedAtMillis = stored.capturedAt(TrackingSnapshot.Part.Flow),
            goalsCapturedAtMillis = stored.capturedAt(TrackingSnapshot.Part.Goals),
        ) ?: TrackingSnapshot.Empty
        val at = now.toEpochMilli()
        var next = transform(base).copy(capturedAtMillis = at)
        next = when (part) {
            TrackingSnapshot.Part.Flow -> next.copy(flowCapturedAtMillis = at)
            TrackingSnapshot.Part.Goals -> next.copy(goalsCapturedAtMillis = at)
        }
        return if (save(next, claim)) next else null
    }

    @Synchronized
    fun clear() {
        prefs.edit(commit = true) {
            remove(KEY)
            remove(OWNER_KEY)
            remove(REJECTED_OWNER_KEY)
        }
    }

    /**
     * The server refused this sign-in's token outside the app. The token stays
     * until the app signs out on its own next request, so widgets ask this to
     * show "sign in" as iOS's do, and the background poll stops.
     */
    @Synchronized
    fun markRejected() {
        val owner = currentOwner() ?: return
        prefs.edit(commit = true) { putString(REJECTED_OWNER_KEY, owner) }
    }

    val isRejected: Boolean
        @Synchronized get() = currentOwner()?.let { it == prefs.getString(REJECTED_OWNER_KEY, null) } == true

    private companion object {
        const val KEY = "timehex.trackingSnapshot"
        const val OWNER_KEY = "timehex.trackingSnapshotOwner"
        const val REJECTED_OWNER_KEY = "timehex.trackingSnapshotRejectedOwner"
    }
}
