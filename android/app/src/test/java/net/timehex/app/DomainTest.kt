package net.timehex.app

import net.timehex.app.manage.GoalDraft
import net.timehex.app.manage.GoalShape
import net.timehex.app.model.Bucket
import net.timehex.app.model.Entry
import net.timehex.app.model.GoalRange
import net.timehex.app.model.GoalTimeType
import net.timehex.app.sync.BucketOrdering
import net.timehex.app.sync.BucketRecents
import net.timehex.app.time.DayBoundary
import net.timehex.app.tracking.EntryDraft
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

class DayBoundaryTest {
    private val chicago = DayBoundary(ZoneId.of("America/Chicago"))

    @Test
    fun dayKeysUseTheAccountZoneNotTheDevice() {
        // 03:00 UTC on the 2nd is still the 1st in Chicago.
        val instant = Instant.parse("2026-07-02T03:00:00Z")
        assertEquals("2026-07-01", chicago.dayKey(instant))
        assertEquals("2026-07-02", DayBoundary(ZoneId.of("Asia/Tokyo")).dayKey(instant))
    }

    @Test
    fun dayBoundsMatchTheServer() {
        val instant = Instant.parse("2026-07-02T03:00:00Z")
        assertEquals(Instant.parse("2026-07-01T05:00:00Z"), chicago.startOfDay(instant))
        assertEquals(Instant.parse("2026-07-02T04:59:59Z"), chicago.endOfDay(instant))
    }

    @Test
    fun aDstChangeDayIsTwentyThreeOrTwentyFiveHours() {
        val spring = chicago.date("2026-03-08")!!
        assertEquals(23 * 3600L, chicago.startOfNextDay(spring).epochSecond - spring.epochSecond)
        val fall = chicago.date("2026-11-01")!!
        assertEquals(25 * 3600L, chicago.startOfNextDay(fall).epochSecond - fall.epochSecond)
    }

    @Test
    fun keysShiftByCalendarDays() {
        assertEquals("2026-03-01", chicago.key("2026-02-28", 1))
        assertEquals("2025-12-31", chicago.key("2026-01-01", -1))
        assertNull(chicago.key("not-a-day", 1))
        assertNull(chicago.localDate("2026-02-30"))
    }

    @Test
    fun monthGridIsSundayFirstWholeWeeks() {
        val days = chicago.monthGridDays(LocalDate.of(2026, 7, 15))
        assertEquals(0, days.size % 7)
        assertEquals(DayOfWeek.SUNDAY, days.first().dayOfWeek)
        assertEquals(LocalDate.of(2026, 6, 28), days.first())
        assertTrue(LocalDate.of(2026, 7, 31) in days)
        // A February that starts on a Sunday fills exactly four rows.
        assertEquals(28, chicago.monthGridDays(LocalDate.of(2026, 2, 1)).size)
    }

    @Test
    fun dayOffsetsCountAccountDays() {
        val start = Instant.parse("2026-07-02T04:00:00Z") // 23:00 on the 1st in Chicago
        val end = Instant.parse("2026-07-02T06:00:00Z") // 01:00 on the 2nd
        assertEquals(1, chicago.dayOffset(start, end))
    }
}

class EntryDraftTest {
    private val now = Instant.parse("2026-07-01T12:00:00Z")

    private fun draft(start: String, end: String, original: Entry? = null) = if (original != null) {
        EntryDraft.of(original).copy(start = Instant.parse(start), end = Instant.parse(end))
    } else {
        EntryDraft(bucketId = 1, start = Instant.parse(start), end = Instant.parse(end))
    }

    @Test
    fun intervalRulesMirrorTheServer() {
        assertEquals("An entry has to end after it starts.", draft("2026-07-01T10:00:00Z", "2026-07-01T10:00:00Z").intervalProblem(now))
        assertEquals("Entries cannot start before the year 2000.", draft("1999-12-31T00:00:00Z", "2000-01-01T01:00:00Z").intervalProblem(now))
        assertEquals("Entries cannot end more than 7 days from now.", draft("2026-07-01T10:00:00Z", "2026-07-09T10:00:00Z").intervalProblem(now))
        assertEquals("An entry cannot be longer than 31 days.", draft("2026-05-01T10:00:00Z", "2026-06-02T10:00:00Z").intervalProblem(now))
        assertNull(draft("2026-07-01T10:00:00Z", "2026-07-01T11:00:00Z").intervalProblem(now))
    }

    @Test
    fun aBucketIsRequired() {
        val noBucket = EntryDraft(start = Instant.parse("2026-07-01T10:00:00Z"), end = Instant.parse("2026-07-01T11:00:00Z"))
        assertFalse(noBucket.isValid)
        assertTrue(noBucket.copy(bucketId = 3).isValid)
    }

    @Test
    fun anUnchangedLegacyEntryStaysEditable() {
        val legacy = Entry(id = 1, startTime = 900_000_000.0, endTime = 900_003_600.0, timeBucketId = 1)
        val opened = EntryDraft.of(legacy)
        assertNull(opened.intervalProblem(now))
        assertEquals(
            "Entries cannot start before the year 2000.",
            opened.copy(end = opened.end.plusSeconds(60)).intervalProblem(now),
        )
    }

    @Test
    fun aLongEntryMayOnlyShrink() {
        val day = 86_400.0
        val long = Entry(id = 1, startTime = 1_780_000_000.0, endTime = 1_780_000_000.0 + 40 * day, timeBucketId = 1)
        val opened = EntryDraft.of(long)
        assertNull(opened.copy(end = opened.end.minusSeconds(3600)).intervalProblem(Instant.ofEpochSecond(1_784_000_000)))
        assertEquals(
            "An entry longer than 31 days can only be kept the same length or shortened.",
            opened.copy(start = opened.start.minusSeconds(3600)).intervalProblem(Instant.ofEpochSecond(1_784_000_000)),
        )
    }

    @Test
    fun editsSendOnlyChangedFieldsWithTheirOpenedValues() {
        val entry = Entry(id = 9, startTime = 1_780_000_000.0, endTime = 1_780_003_600.0, description = "Notes ", timeBucketId = 2)
        val unchanged = EntryDraft.of(entry).copy(description = "Notes")
        val edit = unchanged.edit(entry)
        assertNull(edit.startTime)
        assertNull(edit.description)
        assertNull(edit.bucketId)

        val moved = EntryDraft.of(entry).copy(bucketId = 5, end = entry.end.plusSeconds(60)).edit(entry)
        assertEquals(5, moved.bucketId?.value)
        assertEquals(2, moved.bucketId?.expected)
        assertEquals(1_780_003_660L, moved.endTime?.value)
        assertEquals(1_780_000_000L, moved.startTime?.expected)
    }

    @Test
    fun newEntriesStartWhereTheLastOneEnded() {
        val previous = now.minusSeconds(1800)
        assertEquals(previous, EntryDraft.newEntry(previous, now).start)
        assertEquals(now.minusSeconds(3600), EntryDraft.newEntry(null, now).start)
        assertEquals(now.minusSeconds(3600), EntryDraft.newEntry(now.plusSeconds(60), now).start)
    }
}

class GoalDraftTest {
    private val base = GoalDraft(name = "Focus", code = "FOCU", colorHex = "#22c55e", buckets = listOf(1))

    @Test
    fun reshapingCarriesBoundsAcross() {
        val allDays = base.copy(ranges = listOf(GoalRange(minimum = 3600, maximum = 7200, timeType = GoalTimeType.AllDays)))
        val perDay = allDays.apply(GoalShape.PerDay)
        assertEquals(7, perDay.ranges.size)
        assertTrue(perDay.ranges.all { it.minimum == 3600L && it.maximum == 7200L })

        val split = perDay
            .updateRange(GoalTimeType.Saturday) { it.copy(minimum = 0) }
            .apply(GoalShape.WeekdayWeekend)
        assertEquals(listOf(GoalTimeType.Weekdays, GoalTimeType.Weekends), split.ranges.map { it.timeType })
        // Weekends takes Saturday's bounds, the first of its group.
        assertEquals(0L, split.ranges[1].minimum)
        assertEquals(3600L, split.ranges[0].minimum)
        assertEquals(GoalShape.WeekdayWeekend, split.shape)
    }

    @Test
    fun aGoalNeedsBucketsAndPossibleRanges() {
        assertTrue(base.isValid)
        assertFalse(base.copy(buckets = emptyList()).isValid)
        assertFalse(base.copy(weight = 0.0).isValid)
        val impossible = base.copy(ranges = listOf(GoalRange(minimum = 7200, maximum = 3600, timeType = GoalTimeType.AllDays)))
        assertEquals(1, impossible.impossibleRanges.size)
        assertFalse(impossible.isValid)
    }

    @Test
    fun shapesAreInferredFromRanges() {
        assertEquals(GoalShape.AllDays, GoalShape.inferred(emptyList()))
        assertEquals(GoalShape.PerDay, GoalShape.inferred(listOf(GoalRange(timeType = GoalTimeType.Monday))))
        assertEquals(GoalShape.WeekdayWeekend, GoalShape.inferred(listOf(GoalRange(timeType = GoalTimeType.Weekends))))
    }
}

class BucketOrderingTest {
    private fun bucket(id: Int, name: String) = Bucket(id = id, name = name, code = "B$id$id")

    @Test
    fun recentFirstThenByNameIgnoringCase() {
        val buckets = listOf(bucket(1, "zeta"), bucket(2, "Email"), bucket(3, "alpha"), bucket(4, "email"), bucket(5, "Beta"))
        val ordered = BucketOrdering.order(buckets, recentIds = listOf(5, 99, 1, 5))
        assertEquals(listOf(5, 1), ordered.take(2).map { it.id })
        assertEquals(listOf("alpha", "Email", "email"), ordered.drop(2).map { it.name })
    }

    @Test
    fun recentsKeepEightMostRecentFirst() {
        val recents = BucketRecents(FakeSharedPreferences())
        recents.seedIfEmpty(listOf(4, 4, 2))
        assertEquals(listOf(4, 2), recents.ids)
        (1..10).forEach(recents::record)
        recents.record(3)
        assertEquals(listOf(3, 10, 9, 8, 7, 6, 5, 4), recents.ids)
        recents.seedIfEmpty(listOf(1))
        assertEquals(BucketRecents.LIMIT, recents.ids.size)
    }
}
