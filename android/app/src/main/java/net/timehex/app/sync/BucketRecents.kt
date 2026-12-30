package net.timehex.app.sync

import android.content.SharedPreferences
import androidx.core.content.edit
import net.timehex.app.model.Bucket
import java.text.Collator
import java.util.Locale

/**
 * Which buckets this device started a flow in most recently, most recent
 * first. Device-local on purpose: there is no recents endpoint. Ids rather than
 * buckets, so a rename on the web keeps the list valid; ids that no longer
 * resolve are skipped when the order is applied.
 */
class BucketRecents(private val prefs: SharedPreferences) {
    val ids: List<Int>
        get() = prefs.getString(KEY, null)
            ?.split(",")
            ?.mapNotNull { it.toIntOrNull() }
            .orEmpty()

    /** Moves `bucketId` to the front, dropping the oldest beyond [LIMIT]. */
    @Synchronized
    fun record(bucketId: Int) {
        write(listOf(bucketId) + ids.filter { it != bucketId })
    }

    /** Fills the list from today's activity the first time, so web users get an ordered picker. */
    @Synchronized
    fun seedIfEmpty(bucketIds: List<Int>) {
        if (ids.isNotEmpty() || bucketIds.isEmpty()) return
        write(bucketIds.distinct())
    }

    fun clear() = prefs.edit { remove(KEY) }

    private fun write(list: List<Int>) = prefs.edit { putString(KEY, list.take(LIMIT).joinToString(",")) }

    companion object {
        const val LIMIT = 8
        private const val KEY = "timehex.recentBuckets"
    }
}

object BucketOrdering {
    /**
     * Recently used first in `recentIds` order, then everything else by name,
     * compared case- and accent-insensitively so "email" and "Email" sit together.
     */
    fun order(buckets: List<Bucket>, recentIds: List<Int>): List<Bucket> {
        val byId = LinkedHashMap<Int, Bucket>()
        buckets.forEach { byId.putIfAbsent(it.id, it) }
        val seen = HashSet<Int>()
        val recent = recentIds.mapNotNull { id -> byId[id]?.takeIf { seen.add(id) } }
        val collator = Collator.getInstance(Locale.getDefault()).apply { strength = Collator.PRIMARY }
        val rest = buckets.filter { it.id !in seen }.sortedWith { a, b -> collator.compare(a.name, b.name) }
        return recent + rest
    }
}
