package net.timehex.app.ui.theme

import androidx.compose.runtime.Composable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import kotlin.math.abs
import kotlin.math.cbrt
import kotlin.math.pow
import net.timehex.app.format.HexColor

/**
 * The ways a colour that a person picked is painted, as on the web.
 *
 * People pick white, black and yellow buckets. A dot or a bar shows the colour
 * as it is ([bucketColor]); text and outlines hold its lightness where it can be
 * read, and keep its hue.
 */
object UserColor {
    /** For text and icons: 4.5:1 or better on a panel, on the page and on the colour's own tint. */
    fun ink(color: Color, dark: Boolean) = clamp(color, if (dark) 0.79..1.0 else 0.0..0.46)

    /** For an outline: only a near-white one in light mode, or a near-black one in dark mode, moves. */
    fun edge(color: Color, dark: Boolean) = clamp(color, if (dark) 0.4..1.0 else 0.0..0.88)

    /** Black or white, whichever reads on a solid fill of the colour. */
    fun inkOn(color: Color) = if (color.luminance() > 0.179f) Color.Black else Color.White

    /**
     * Moves the colour's OKLab lightness into `range` and leaves its hue alone.
     * Chroma is lowered when the result would fall outside sRGB, as CSS does.
     */
    private fun clamp(color: Color, range: ClosedFloatingPointRange<Double>): Color {
        val lab = OkLab.of(color)
        val lightness = lab.lightness.coerceIn(range)
        if (kotlin.math.abs(lightness - lab.lightness) <= 0.0001) return color.copy(alpha = 1f)
        val moved = lab.copy(lightness = lightness)
        if (moved.isInGamut) return moved.color
        var low = 0.0
        var high = 1.0
        repeat(12) {
            val middle = (low + high) / 2
            if (moved.withChroma(middle).isInGamut) low = middle else high = middle
        }
        return moved.withChroma(low).color
    }

    private data class OkLab(val lightness: Double, val greenRed: Double, val blueYellow: Double) {
        fun withChroma(part: Double) = copy(greenRed = greenRed * part, blueYellow = blueYellow * part)

        private val linear: List<Double>
            get() {
                val long = (lightness + 0.3963377774 * greenRed + 0.2158037573 * blueYellow).pow(3)
                val medium = (lightness - 0.1055613458 * greenRed - 0.0638541728 * blueYellow).pow(3)
                val short = (lightness - 0.0894841775 * greenRed - 1.2914855480 * blueYellow).pow(3)
                return listOf(
                    4.0767416621 * long - 3.3077115913 * medium + 0.2309699292 * short,
                    -1.2684380046 * long + 2.6097574011 * medium - 0.3413193965 * short,
                    -0.0041960863 * long - 0.7034186147 * medium + 1.7076147010 * short,
                )
            }

        val isInGamut: Boolean get() = linear.all { it in -0.001..1.001 }

        val color: Color
            get() {
                val (red, green, blue) = linear.map(::encoded)
                return Color(red, green, blue)
            }

        companion object {
            fun of(color: Color): OkLab {
                val red = decoded(color.red)
                val green = decoded(color.green)
                val blue = decoded(color.blue)
                val long = cbrt(0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue)
                val medium = cbrt(0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue)
                val short = cbrt(0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue)
                return OkLab(
                    0.2104542553 * long + 0.7936177850 * medium - 0.0040720468 * short,
                    1.9779984951 * long - 2.4285922050 * medium + 0.4505937099 * short,
                    0.0259040371 * long + 0.7827717662 * medium - 0.8086757660 * short,
                )
            }

            private fun decoded(value: Float): Double =
                if (value <= 0.04045f) value / 12.92 else ((value + 0.055) / 1.055).pow(2.4)

            private fun encoded(value: Double): Float {
                val clamped = value.coerceIn(0.0, 1.0)
                return (if (clamped <= 0.0031308) 12.92 * clamped else 1.055 * clamped.pow(1 / 2.4) - 0.055).toFloat()
            }
        }
    }
}

fun parsedColor(hex: String?): Color? = HexColor.parse(hex)?.let { Color(it) }

/** A stored colour as it is, or the theme's stand-in when it's missing or not valid CSS hex. */
@Composable
@ReadOnlyComposable
fun bucketColor(hex: String?): Color = parsedColor(hex) ?: TimeHexTheme.colors.unassignedBucket

/** The same colour for text and icons ([UserColor.ink]). */
@Composable
@ReadOnlyComposable
fun inkColor(hex: String?): Color = UserColor.ink(bucketColor(hex), TimeHexTheme.colors.isDark)

/** The same colour for an outline ([UserColor.edge]). */
@Composable
@ReadOnlyComposable
fun edgeColor(hex: String?): Color = UserColor.edge(bucketColor(hex), TimeHexTheme.colors.isDark)

/** The same colour as a faint background, as strong as the theme says. */
@Composable
@ReadOnlyComposable
fun tintColor(hex: String?): Color = bucketColor(hex).copy(alpha = TimeHexTheme.colors.tint)
