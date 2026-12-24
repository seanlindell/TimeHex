package net.timehex.app.model

/**
 * What an `entry/edit` request changes: each changed field with the value it
 * held when the entry was opened (#316). A null field is left out, so the
 * server keeps what it has; a sent one carries its `expected` value and the
 * server refuses the whole edit when the stored value no longer matches.
 */
data class EntryEdit(
    val description: Change<String>? = null,
    val bucketId: Change<Int>? = null,
    /** Sent together with `endTime` or not at all, like the web form. */
    val startTime: Change<Long>? = null,
    val endTime: Change<Long>? = null,
    /** Replaces the tags outright; `expected` is compared as a set. */
    val tagIds: Change<List<Int>>? = null,
) {
    data class Change<T>(val value: T, val expected: T?)

    val isEmpty: Boolean
        get() = description == null && bucketId == null && startTime == null && endTime == null && tagIds == null
}
