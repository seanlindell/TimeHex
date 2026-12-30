package net.timehex.app.format

import java.time.Instant
import java.time.LocalTime
import java.time.ZoneId
import java.time.chrono.IsoChronology
import java.time.format.DateTimeFormatter
import java.time.format.DateTimeFormatterBuilder
import java.time.format.FormatStyle
import java.util.Locale

/**
 * Times of day as text, on the clock they are told to use: `ClockFormat`
 * decides which. Durations and running timers don't come through here.
 */
object ClockText {
    /**
     * `3:05 PM` or `15:05`. The locale's own way of writing a time when that is
     * on the wanted clock; `FormatStyle.SHORT` alone follows the locale and
     * ignores both the account's choice and the device's 24-hour switch.
     */
    fun formatter(is24Hour: Boolean, zone: ZoneId, locale: Locale = Locale.getDefault(Locale.Category.FORMAT)): DateTimeFormatter {
        val own = DateTimeFormatterBuilder.getLocalizedDateTimePattern(null, FormatStyle.SHORT, IsoChronology.INSTANCE, locale)
        val pattern = when {
            isPattern24Hour(own) == is24Hour -> own
            is24Hour -> "HH:mm"
            else -> "h:mm a"
        }
        return DateTimeFormatter.ofPattern(pattern, locale).withZone(zone)
    }

    /** A whole hour of the day (0–23) for a narrow label: `3 PM` or `15:00`. */
    fun hour(hour: Int, is24Hour: Boolean, locale: Locale = Locale.getDefault(Locale.Category.FORMAT)): String =
        LocalTime.of(hour, 0).format(DateTimeFormatter.ofPattern(if (is24Hour) "HH:mm" else "h a", locale))

    /** A date and a time, in the device's zone. */
    fun dateAndTime(
        instant: Instant,
        is24Hour: Boolean,
        zone: ZoneId = ZoneId.systemDefault(),
        locale: Locale = Locale.getDefault(Locale.Category.FORMAT),
    ): String {
        val date = DateTimeFormatter.ofLocalizedDate(FormatStyle.MEDIUM).withLocale(locale).withZone(zone)
        return "${date.format(instant)}, ${formatter(is24Hour, zone, locale).format(instant)}"
    }

    /** Whether a pattern's hour field, outside quoted text, runs past 12. */
    private fun isPattern24Hour(pattern: String): Boolean = pattern.replace(Regex("'[^']*'"), "").any { it == 'H' || it == 'k' }
}
