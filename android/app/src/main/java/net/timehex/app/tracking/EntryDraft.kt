package net.timehex.app.tracking

import net.timehex.app.model.Entry
import net.timehex.app.model.EntryEdit
import net.timehex.app.model.Epoch
import net.timehex.app.model.Tag
import java.time.Instant

/**
 * The editable shape of a time entry, shared by the add and edit forms.
 * `bucketId` is null only for a brand-new entry; [isValid] keeps that, and
 * every interval `entry/create` would reject, from reaching the server.
 */
data class EntryDraft(
    val bucketId: Int? = null,
    val start: Instant,
    val end: Instant,
    val description: String = "",
    val tagIds: List<Int> = emptyList(),
    private val original: Entry? = null,
    /** Baseline tags for conflict checks; pruned alongside [tagIds] when a tag is deleted. */
    private val expectedTagIds: List<Int>? = null,
) {
    val duration: Double get() = (end.toEpochMilli() - start.toEpochMilli()) / 1000.0

    val isValid: Boolean get() = bucketId != null && intervalProblem() == null

    /**
     * Mirrors `shared/utils/entryBounds.ts` on the whole seconds the client
     * sends. Unchanged legacy times are editable, and a long timer may be shortened.
     */
    fun intervalProblem(now: Instant = Instant.now()): String? {
        val startSeconds = Epoch.seconds(start)
        val endSeconds = Epoch.seconds(end)
        if (startSeconds >= endSeconds) return "An entry has to end after it starts."
        if (original != null && start == original.start && end == original.end) return null
        if (startSeconds < 946_684_800) return "Entries cannot start before the year 2000."
        val day = 24L * 60 * 60
        if (endSeconds > Epoch.seconds(now) + 7 * day) return "Entries cannot end more than 7 days from now."
        val originalLength = original?.duration?.toLong() ?: 0
        if (endSeconds - startSeconds > maxOf(31 * day, originalLength)) {
            return if (originalLength > 31 * day) {
                "An entry longer than 31 days can only be kept the same length or shortened."
            } else {
                "An entry cannot be longer than 31 days."
            }
        }
        return null
    }

    /**
     * Drops tag ids removed from the account's catalog from both the draft and
     * its conflict baseline once a fresh catalog has loaded ([catalogVersion] > 0).
     */
    fun pruneDeletedTags(available: List<Tag>, catalogVersion: Int): EntryDraft {
        if (catalogVersion <= 0) return this
        val valid = available.mapTo(HashSet()) { it.id }
        val prunedDraft = tagIds.filter { it in valid }
        val prunedExpected = expectedTagIds?.filter { it in valid }
        return if (prunedDraft == tagIds && prunedExpected == expectedTagIds) {
            this
        } else {
            copy(tagIds = prunedDraft, expectedTagIds = prunedExpected)
        }
    }

    /**
     * What saving this draft over `entry` changes, with what `entry` held for
     * each changed field (#316). `entry` is the entry as the form opened it.
     * The description compares trimmed (the web doesn't trim), but the
     * expected value sent is the stored one, untrimmed.
     */
    fun edit(entry: Entry): EntryEdit {
        val opened = of(entry)
        val start = Epoch.seconds(start)
        val end = Epoch.seconds(end)
        val openedStart = Epoch.seconds(opened.start)
        val openedEnd = Epoch.seconds(opened.end)
        val times = start != openedStart || end != openedEnd
        val expectedTags = expectedTagIds ?: opened.tagIds
        return EntryEdit(
            startTime = if (times) EntryEdit.Change(start, openedStart) else null,
            endTime = if (times) EntryEdit.Change(end, openedEnd) else null,
            bucketId = bucketId?.takeIf { it != opened.bucketId }?.let { EntryEdit.Change(it, opened.bucketId) },
            description = if (description != opened.description.trim()) EntryEdit.Change(description, opened.description) else null,
            tagIds = if (tagIds.toSet() != expectedTags.toSet()) EntryEdit.Change(tagIds, expectedTags) else null,
        )
    }

    companion object {
        /** How long a manual entry is assumed to be when nothing earlier today anchors it. */
        private const val DEFAULT_LENGTH_SECONDS = 3600L

        /**
         * Defaults for "add entry": it ends now and starts where the last entry
         * left off, the usual case being a gap you forgot to track.
         * `previousEnd` is ignored unless it's actually in the past.
         */
        fun newEntry(previousEnd: Instant?, now: Instant = Instant.now()): EntryDraft {
            val fallback = now.minusSeconds(DEFAULT_LENGTH_SECONDS)
            val start = previousEnd?.takeIf { it < now } ?: fallback
            return EntryDraft(start = start, end = now)
        }

        fun of(entry: Entry): EntryDraft {
            val initialTagIds = entry.tags.map { it.id }
            return EntryDraft(
                bucketId = entry.timeBucketId,
                start = entry.start,
                end = entry.end,
                description = entry.description.orEmpty(),
                tagIds = initialTagIds,
                original = entry,
                expectedTagIds = initialTagIds,
            )
        }
    }
}
