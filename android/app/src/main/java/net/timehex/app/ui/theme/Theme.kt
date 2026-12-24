package net.timehex.app.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import net.timehex.app.format.HexColor

/** The app's semantic colours, the same values the iOS app's `Theme.Colors` uses. */
@Immutable
data class TimeHexColors(
    val primary: Color,
    val success: Color,
    val over: Color,
    val danger: Color,
    /** Text and icons on a `danger` fill: white on the light theme's red, dark red on the dark theme's lighter one. */
    val onDanger: Color,
    val unassignedBucket: Color,
)

private val LightTimeHex = TimeHexColors(
    primary = Color(0xFF16A34A),
    success = Color(0xFF16A34A),
    over = Color(0xFFEA580C),
    danger = Color(0xFFDC2626),
    onDanger = Color.White,
    unassignedBucket = Color(0xFF94A3B8),
)

private val DarkTimeHex = TimeHexColors(
    primary = Color(0xFF4ADE80),
    success = Color(0xFF4ADE80),
    over = Color(0xFFFB923C),
    danger = Color(0xFFF87171),
    onDanger = Color(0xFF450A0A),
    unassignedBucket = Color(0xFF64748B),
)

private val LocalTimeHexColors = staticCompositionLocalOf { LightTimeHex }

object TimeHexTheme {
    val colors: TimeHexColors
        @Composable @ReadOnlyComposable
        get() = LocalTimeHexColors.current
}

/** Elapsed time and durations; tabular digits stop a ticking timer from jittering. */
object TimeHexType {
    val timer = TextStyle(fontSize = 52.sp, fontWeight = FontWeight.Bold, fontFeatureSettings = "tnum")
    val duration = TextStyle(fontFeatureSettings = "tnum")
    val code = TextStyle(fontSize = 20.sp, fontWeight = FontWeight.Bold, fontFamily = FontFamily.Default)
}

/** A stored colour, or the theme's stand-in when it's missing or not valid CSS hex. */
@Composable
@ReadOnlyComposable
fun bucketColor(hex: String?): Color = HexColor.parse(hex)?.let { Color(it) } ?: TimeHexTheme.colors.unassignedBucket

fun parsedColor(hex: String?): Color? = HexColor.parse(hex)?.let { Color(it) }

@Composable
fun TimeHexAppTheme(darkTheme: Boolean = isSystemInDarkTheme(), content: @Composable () -> Unit) {
    val semantic = if (darkTheme) DarkTimeHex else LightTimeHex
    // Brand green leads; Material You's dynamic colour would replace it, so it stays off.
    val scheme = if (darkTheme) {
        darkColorScheme(
            primary = Color(0xFF4ADE80),
            onPrimary = Color(0xFF00391A),
            primaryContainer = Color(0xFF14532D),
            onPrimaryContainer = Color(0xFFBBF7D0),
            secondary = Color(0xFF86EFAC),
            error = Color(0xFFF87171),
        )
    } else {
        lightColorScheme(
            primary = Color(0xFF15803D),
            onPrimary = Color.White,
            primaryContainer = Color(0xFFDCFCE7),
            onPrimaryContainer = Color(0xFF14532D),
            secondary = Color(0xFF166534),
            error = Color(0xFFB91C1C),
        )
    }
    androidx.compose.runtime.CompositionLocalProvider(LocalTimeHexColors provides semantic) {
        MaterialTheme(colorScheme = scheme, content = content)
    }
}
