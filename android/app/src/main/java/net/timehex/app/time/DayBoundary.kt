package net.timehex.app.time

import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit
import java.time.temporal.TemporalAdjusters

/**
 * Day-boundary math in a specific timezone.
 *
 * Every "today" in TimeHex is anchored to the **account** timezone, never the
 * device's: a user in Tokyo reviewing an account set to `America/Chicago` must
 * see Chicago's today, because that is the day the server aggregated.
 *
 * Mirrors the server's Luxon usage (`startOf("day")` / `endOf("day")`),
 * including its inclusive end bound.
 */
data class DayBoundary(val zone: ZoneId) {
    /** First instant of the day containing `instant`; DST-correct where midnight doesn't exist. */
    fun startOfDay(instant: Instant): Instant = localDate(instant).atStartOfDay(zone).toInstant()

    /** First instant of the following day: the exclusive upper bound. */
    fun startOfNextDay(instant: Instant): Instant = localDate(instant).plusDays(1).atStartOfDay(zone).toInstant()

    /** Last whole second of the day, matching the server's `floor(endOf("day").toSeconds())`. */
    fun endOfDay(instant: Instant): Instant = startOfNextDay(instant).minusSeconds(1)

    fun localDate(instant: Instant): LocalDate = instant.atZone(zone).toLocalDate()

    fun zoned(instant: Instant): ZonedDateTime = instant.atZone(zone)

    /** `yyyy-MM-dd` in the account timezone: the key the record and composite endpoints take. */
    fun dayKey(instant: Instant): String = localDate(instant).format(DateTimeFormatter.ISO_LOCAL_DATE)

    fun dayKey(date: LocalDate): String = date.format(DateTimeFormatter.ISO_LOCAL_DATE)

    /** Parses a `yyyy-MM-dd` key back into the first instant of that day; null for anything else. */
    fun date(key: String): Instant? = localDate(key)?.atStartOfDay(zone)?.toInstant()

    fun localDate(key: String): LocalDate? {
        val parts = key.split("-")
        if (parts.size != 3) return null
        val (year, month, day) = parts.map { it.toIntOrNull() ?: return null }
        return runCatching { LocalDate.of(year, month, day) }.getOrNull()
    }

    fun key(key: String, shiftedBy: Long): String? = localDate(key)?.plusDays(shiftedBy)?.let(::dayKey)

    /** Every day of the month containing `date` in a Sunday-first grid, padded to whole weeks. */
    fun monthGridDays(date: LocalDate): List<LocalDate> {
        val first = date.withDayOfMonth(1)
        val gridStart = first.with(TemporalAdjusters.previousOrSame(DayOfWeek.SUNDAY))
        val leading = ChronoUnit.DAYS.between(gridStart, first).toInt()
        val cells = ((first.lengthOfMonth() + leading + 6) / 7) * 7
        return (0 until cells).map { gridStart.plusDays(it.toLong()) }
    }

    fun isSameDay(a: Instant, b: Instant): Boolean = localDate(a) == localDate(b)

    fun isToday(instant: Instant, now: Instant = Instant.now()) = isSameDay(instant, now)

    /** Account-local days from `from` to `to`. */
    fun dayOffset(from: Instant, to: Instant, endZone: ZoneId = zone): Long =
        ChronoUnit.DAYS.between(localDate(from), to.atZone(endZone).toLocalDate())

    /** The instant at `time` on `date`, resolving DST gaps forward like the platform does. */
    fun instant(date: LocalDate, time: LocalTime): Instant = ZonedDateTime.of(date, time, zone).toInstant()
}
