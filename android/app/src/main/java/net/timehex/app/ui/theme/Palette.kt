package net.timehex.app.ui.theme

import androidx.compose.material3.Text
import androidx.compose.runtime.Immutable
import androidx.compose.ui.graphics.Color

/** One colour of a theme, as it is in light and in dark mode. */
@Immutable
data class ThemeColor(val light: Long, val dark: Long) {
    fun of(dark: Boolean) = Color(if (dark) this.dark else light)
}

/**
 * Every colour the app itself paints with, as one value.
 *
 * A theme is one of these: a second palette recolours the app, Material's own
 * components included, without a change to any screen. The names and the
 * meanings are the web's (`main.css`) and the iOS app's, so the three can share
 * a theme. Colours a person picked (buckets, tags, goals) and the score
 * gradient are data and are not in here.
 */
@Immutable
data class Palette(
    /** Actions, selection and links. */
    val primary: ThemeColor,
    /** Text and icons on a `primary` fill. */
    val onPrimary: ThemeColor,
    /** The page behind the panels. */
    val shell: ThemeColor,
    /** Cards and list rows. */
    val panel: ThemeColor,
    /** Wells and tracks: the empty part of a bar. */
    val inset: ThemeColor,
    val border: ThemeColor,
    /** Titles and the numbers that matter. */
    val highlighted: ThemeColor,
    val text: ThemeColor,
    /** Secondary text. Holds 4.5:1 on `shell` and on `panel`. */
    val muted: ThemeColor,
    val error: ThemeColor,
    /** Text and icons on an `error` fill. */
    val onError: ThemeColor,
    val warning: ThemeColor,
    val success: ThemeColor,
    /** Stands in for a bucket's colour that is missing or not valid. */
    val unassigned: ThemeColor,
    /** How much of a bucket's colour tints a block's background. */
    val lightTint: Float = 0.09f,
    val darkTint: Float = 0.16f,
) {
    companion object {
        /** The web's emerald on its green-tinted greys. */
        val Emerald = Palette(
            primary = ThemeColor(0xFF007A55, 0xFF00BC7D),
            onPrimary = ThemeColor(0xFFFFFFFF, 0xFF0A110E),
            shell = ThemeColor(0xFFF5F8F6, 0xFF0A110E),
            panel = ThemeColor(0xFFFFFFFF, 0xFF131D19),
            inset = ThemeColor(0xFFD9E2DD, 0xFF33423B),
            border = ThemeColor(0xFFD9E2DD, 0xFF2A3932),
            highlighted = ThemeColor(0xFF0A110E, 0xFFFFFFFF),
            text = ThemeColor(0xFF1F2C26, 0xFFD9E2DD),
            muted = ThemeColor(0xFF5B6E65, 0xFF93A69D),
            error = ThemeColor(0xFFC10007, 0xFFFF6467),
            onError = ThemeColor(0xFFFFFFFF, 0xFF0A110E),
            warning = ThemeColor(0xFF894B00, 0xFFFDC700),
            success = ThemeColor(0xFF016630, 0xFF05DF72),
            unassigned = ThemeColor(0xFF94A3B8, 0xFF64748B),
        )
    }
}

/** The palette's colours in the mode in use: what `TimeHexTheme.colors` gives a screen. */
@Immutable
class TimeHexColors(palette: Palette, val isDark: Boolean) {
    val primary = palette.primary.of(isDark)
    val onPrimary = palette.onPrimary.of(isDark)
    val shell = palette.shell.of(isDark)
    val panel = palette.panel.of(isDark)
    val inset = palette.inset.of(isDark)
    val border = palette.border.of(isDark)
    val highlighted = palette.highlighted.of(isDark)
    val text = palette.text.of(isDark)
    val muted = palette.muted.of(isDark)
    val error = palette.error.of(isDark)
    val onError = palette.onError.of(isDark)
    val warning = palette.warning.of(isDark)
    val success = palette.success.of(isDark)
    val unassignedBucket = palette.unassigned.of(isDark)
    val tint = if (isDark) palette.darkTint else palette.lightTint
}
