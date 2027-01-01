package net.timehex.app.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.text.ExperimentalTextApi
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import net.timehex.app.R

private val LocalTimeHexColors = staticCompositionLocalOf { TimeHexColors(Palette.Emerald, isDark = false) }

object TimeHexTheme {
    val colors: TimeHexColors
        @Composable @ReadOnlyComposable
        get() = LocalTimeHexColors.current
}

/** Manrope, the web's typeface: one variable font file, at the weights the app uses. */
@OptIn(ExperimentalTextApi::class)
private val Manrope = FontFamily(
    listOf(FontWeight.Medium, FontWeight.SemiBold, FontWeight.Bold, FontWeight.ExtraBold).map { weight ->
        Font(R.font.manrope, weight, variationSettings = FontVariation.Settings(FontVariation.weight(weight.weight)))
    },
)

private fun manrope(size: Double, lineHeight: Int, weight: FontWeight = FontWeight.Medium, tracking: Double = 0.0) =
    TextStyle(fontFamily = Manrope, fontSize = size.sp, lineHeight = lineHeight.sp, fontWeight = weight, letterSpacing = tracking.sp)

/** What Material's own text styles don't name. */
object TimeHexType {
    /** Elapsed time and durations; tabular digits stop a ticking timer from jittering. */
    val timer = manrope(50.0, 58, FontWeight.ExtraBold, -1.5).copy(fontFeatureSettings = "tnum")
    val duration = manrope(14.5, 20, FontWeight.SemiBold).copy(fontFeatureSettings = "tnum")

    /** A bucket's code, from the largest place it is drawn to the smallest. */
    val hero = manrope(32.0, 38, FontWeight.ExtraBold, -1.2)
    val tile = manrope(24.0, 28, FontWeight.ExtraBold, -0.8)
    val code = manrope(18.0, 22, FontWeight.ExtraBold, -0.4)
    val codeCompact = manrope(13.0, 17, FontWeight.ExtraBold, -0.4)
    val tag = manrope(12.0, 16, FontWeight.Bold)
}

private val TimeHexTypography = Typography(
    displaySmall = manrope(34.0, 42, FontWeight.ExtraBold, -1.2),
    headlineMedium = manrope(28.0, 36, FontWeight.ExtraBold, -0.8),
    headlineSmall = manrope(26.0, 32, FontWeight.ExtraBold, -0.8),
    titleLarge = manrope(24.0, 30, FontWeight.ExtraBold, -0.7),
    titleMedium = manrope(18.0, 24, FontWeight.ExtraBold, -0.2),
    titleSmall = manrope(16.0, 22, FontWeight.Bold),
    bodyLarge = manrope(16.0, 24),
    bodyMedium = manrope(14.5, 21),
    bodySmall = manrope(13.0, 18),
    labelLarge = manrope(14.5, 20, FontWeight.SemiBold),
    labelMedium = manrope(13.0, 18, FontWeight.SemiBold),
    labelSmall = manrope(12.0, 16),
)

private val TimeHexShapes = Shapes(
    extraSmall = RoundedCornerShape(12.dp),
    small = RoundedCornerShape(12.dp),
    medium = RoundedCornerShape(20.dp),
    large = RoundedCornerShape(20.dp),
    extraLarge = RoundedCornerShape(28.dp),
)

/**
 * Material's roles, filled from the palette, so its bars, dialogs, menus and
 * pickers take the theme too. Material You's dynamic colour would replace the
 * account's theme with the wallpaper's, so it stays off.
 */
private fun colorScheme(colors: TimeHexColors): ColorScheme = with(colors) {
    val selected = primary.copy(alpha = if (isDark) 0.22f else 0.12f).compositeOver(panel)
    val danger = error.copy(alpha = if (isDark) 0.18f else 0.08f).compositeOver(panel)
    (if (isDark) darkColorScheme() else lightColorScheme()).copy(
        primary = primary,
        onPrimary = onPrimary,
        primaryContainer = selected,
        onPrimaryContainer = primary,
        inversePrimary = primary,
        secondary = primary,
        onSecondary = onPrimary,
        secondaryContainer = selected,
        onSecondaryContainer = primary,
        tertiary = primary,
        onTertiary = onPrimary,
        tertiaryContainer = selected,
        onTertiaryContainer = primary,
        background = shell,
        onBackground = text,
        surface = shell,
        onSurface = highlighted,
        surfaceVariant = inset,
        onSurfaceVariant = muted,
        surfaceTint = primary,
        inverseSurface = highlighted,
        inverseOnSurface = shell,
        error = error,
        onError = onError,
        errorContainer = danger,
        onErrorContainer = error,
        outline = muted,
        outlineVariant = border,
        surfaceBright = panel,
        surfaceDim = shell,
        surfaceContainerLowest = panel,
        surfaceContainerLow = panel,
        surfaceContainer = panel,
        surfaceContainerHigh = panel,
        surfaceContainerHighest = inset.copy(alpha = 0.6f).compositeOver(panel),
    )
}

@Composable
fun TimeHexAppTheme(palette: Palette = Palette.Emerald, darkTheme: Boolean = isSystemInDarkTheme(), content: @Composable () -> Unit) {
    val colors = remember(palette, darkTheme) { TimeHexColors(palette, darkTheme) }
    val scheme = remember(colors) { colorScheme(colors) }
    CompositionLocalProvider(LocalTimeHexColors provides colors) {
        MaterialTheme(colorScheme = scheme, typography = TimeHexTypography, shapes = TimeHexShapes, content = content)
    }
}
