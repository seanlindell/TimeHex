package net.timehex.app.format

import java.text.NumberFormat
import java.util.Locale
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.roundToInt

/**
 * Duration strings that match the web app character for character
 * (`app/utils/formatDuration.ts`): 90 seconds is "01:30", 3690 is "1:01:30".
 */
object DurationFormatter {
    /** `alwaysShowHours` keeps a running timer from reflowing at the hour. */
    fun string(seconds: Double, alwaysShowHours: Boolean = false): String {
        val total = seconds.coerceAtLeast(0.0).toLong()
        val hours = total / 3600
        val minutes = (total % 3600) / 60
        val secs = total % 60
        return if (hours == 0L && !alwaysShowHours) {
            String.format(Locale.ROOT, "%02d:%02d", minutes, secs)
        } else {
            String.format(Locale.ROOT, "%d:%02d:%02d", hours, minutes, secs)
        }
    }

    /** Compact form for dense lists: "2h 5m", "45m". */
    fun compact(seconds: Double): String {
        val total = seconds.coerceAtLeast(0.0).toLong()
        val hours = total / 3600
        val minutes = (total % 3600) / 60
        return when {
            hours == 0L -> "${minutes}m"
            minutes == 0L -> "${hours}h"
            else -> "${hours}h ${minutes}m"
        }
    }

    /** [compact], with seconds below a minute, as the web's `formatHoursMinutes`: 20 seconds is not "0m". */
    fun readable(seconds: Double): String {
        val whole = seconds.coerceAtLeast(0.0).toLong()
        return if (whole in 1..59) "${whole}s" else compact(seconds)
    }

    /** A gap that is there, however small: half a second over is "1s", never "0m". */
    fun gap(seconds: Double): String = if (seconds > 0 && seconds < 60) readable(ceil(seconds)) else compact(seconds)
}

/**
 * The web calendar's day-completion colours, interpolated between fixed
 * stops (red, orange, yellow, green, cyan) and rounded per channel like the
 * web's `Math.round`, so both clients land on the same value.
 */
object CompletionGradient {
    private class Stop(val position: Double, val red: Double, val green: Double, val blue: Double)

    private val stops = listOf(
        Stop(0.0, 255.0, 0.0, 0.0),
        Stop(25.0, 255.0, 165.0, 0.0),
        Stop(50.0, 255.0, 255.0, 0.0),
        Stop(75.0, 0.0, 255.0, 0.0),
        Stop(100.0, 45.0, 237.0, 255.0),
    )

    data class Channels(val red: Int, val green: Int, val blue: Int) {
        val argb: Int get() = (0xFF shl 24) or (red shl 16) or (green shl 8) or blue
    }

    /** `percentage` is 0–100, clamped. */
    fun components(percentage: Double): Channels {
        val clamped = percentage.coerceIn(0.0, 100.0)
        var lower = stops.first()
        var upper = stops.last()
        for (index in 0 until stops.size - 1) {
            if (clamped >= stops[index].position && clamped <= stops[index + 1].position) {
                lower = stops[index]
                upper = stops[index + 1]
                break
            }
        }
        val range = upper.position - lower.position
        val factor = if (range == 0.0) 0.0 else (clamped - lower.position) / range
        fun channel(from: Double, to: Double) = Math.round(from + (to - from) * factor).toInt()
        return Channels(channel(lower.red, upper.red), channel(lower.green, upper.green), channel(lower.blue, upper.blue))
    }

    fun argb(percentage: Double): Int = components(percentage).argb

    /** A percentage the way the web renders it: two decimals. */
    fun text(percentage: Double, locale: Locale = Locale.getDefault()): String {
        val value = if (abs(percentage) < 0.005) 0.0 else percentage
        val format = NumberFormat.getPercentInstance(locale).apply {
            minimumFractionDigits = 2
            maximumFractionDigits = 2
        }
        return format.format(value / 100)
    }
}

/**
 * Parses a stored bucket/tag/goal colour the way a browser would: the four CSS
 * hex forms (`#RGB`, `#RGBA`, `#RRGGBB`, `#RRGGBBAA`), with or without `#`.
 * Anything else is null, as CSS ignores it too; callers fall back to a theme
 * colour rather than showing black.
 */
object HexColor {
    /**
     * Whether a typed colour is one the server will store: six hex digits or
     * the three-digit shorthand it expands (`normalizeHexColor`), `#` optional.
     * [parse] reads more (the alpha forms) because it draws stored colours.
     */
    fun isWritable(text: String): Boolean {
        val digits = text.trim().removePrefix("#")
        return (digits.length == 6 || digits.length == 3) && digits.all { it.isDigit() || it.lowercaseChar() in 'a'..'f' }
    }

    fun parse(hex: String?): Int? {
        var value = hex?.trim() ?: return null
        if (value.startsWith("#")) value = value.substring(1)
        if (value.isEmpty() || !value.all { it.isDigit() || it.lowercaseChar() in 'a'..'f' }) return null
        val red: Int
        val green: Int
        val blue: Int
        var alpha = 255
        when (value.length) {
            3, 4 -> {
                val digits = value.map { it.digitToInt(16) * 17 }
                red = digits[0]
                green = digits[1]
                blue = digits[2]
                if (digits.size == 4) alpha = digits[3]
            }
            6, 8 -> {
                val number = value.toLong(16)
                if (value.length == 6) {
                    red = ((number shr 16) and 0xFF).toInt()
                    green = ((number shr 8) and 0xFF).toInt()
                    blue = (number and 0xFF).toInt()
                } else {
                    red = ((number shr 24) and 0xFF).toInt()
                    green = ((number shr 16) and 0xFF).toInt()
                    blue = ((number shr 8) and 0xFF).toInt()
                    alpha = (number and 0xFF).toInt()
                }
            }
            else -> return null
        }
        return (alpha shl 24) or (red shl 16) or (green shl 8) or blue
    }

    /** Lower-case `#rrggbb`, which is what the management forms store. */
    fun string(argb: Int): String = String.format(Locale.ROOT, "#%06x", argb and 0xFFFFFF)

    /** A random, readable colour, like the iOS editor's (HSB saturation 0.65, brightness 0.85). */
    fun random(random: kotlin.random.Random = kotlin.random.Random.Default): String {
        val hsv = floatArrayOf(random.nextFloat() * 360f, 0.65f, 0.85f)
        return string(hsvToArgb(hsv[0], hsv[1], hsv[2]))
    }

    /** Pure HSV conversion, so it works in unit tests without android.graphics. */
    fun hsvToArgb(hue: Float, saturation: Float, value: Float): Int {
        val c = value * saturation
        val h = (hue % 360f) / 60f
        val x = c * (1 - abs(h % 2 - 1))
        val (r, g, b) = when (h.toInt()) {
            0 -> Triple(c, x, 0f)
            1 -> Triple(x, c, 0f)
            2 -> Triple(0f, c, x)
            3 -> Triple(0f, x, c)
            4 -> Triple(x, 0f, c)
            else -> Triple(c, 0f, x)
        }
        val m = value - c
        fun channel(v: Float) = ((v + m) * 255).roundToInt().coerceIn(0, 255)
        return (0xFF shl 24) or (channel(r) shl 16) or (channel(g) shl 8) or channel(b)
    }
}
