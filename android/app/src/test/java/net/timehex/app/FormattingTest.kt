package net.timehex.app

import net.timehex.app.format.CompletionGradient
import net.timehex.app.format.DurationFormatter
import net.timehex.app.format.HexColor
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Locale
import kotlin.random.Random

class FormattingTest {
    @Test
    fun durationsMatchTheWeb() {
        assertEquals("00:00", DurationFormatter.string(0.0))
        assertEquals("01:30", DurationFormatter.string(90.0))
        assertEquals("1:01:30", DurationFormatter.string(3690.0))
        assertEquals("0:01:30", DurationFormatter.string(90.0, alwaysShowHours = true))
        assertEquals("00:00", DurationFormatter.string(-5.0))
        assertEquals("100:00:00", DurationFormatter.string(360_000.0))
    }

    @Test
    fun compactDurations() {
        assertEquals("0m", DurationFormatter.compact(59.0))
        assertEquals("45m", DurationFormatter.compact(45 * 60.0))
        assertEquals("2h", DurationFormatter.compact(7200.0))
        assertEquals("2h 5m", DurationFormatter.compact(7500.0))
    }

    @Test
    fun gradientStopsAndInterpolation() {
        assertEquals(CompletionGradient.Channels(255, 0, 0), CompletionGradient.components(0.0))
        assertEquals(CompletionGradient.Channels(255, 165, 0), CompletionGradient.components(25.0))
        assertEquals(CompletionGradient.Channels(255, 255, 0), CompletionGradient.components(50.0))
        assertEquals(CompletionGradient.Channels(0, 255, 0), CompletionGradient.components(75.0))
        assertEquals(CompletionGradient.Channels(45, 237, 255), CompletionGradient.components(100.0))
        // Halfway between red and orange: 82.5 rounds up, as Math.round does on the web.
        assertEquals(CompletionGradient.Channels(255, 83, 0), CompletionGradient.components(12.5))
        // Clamped at both ends.
        assertEquals(CompletionGradient.components(0.0), CompletionGradient.components(-10.0))
        assertEquals(CompletionGradient.components(100.0), CompletionGradient.components(150.0))
    }

    @Test
    fun percentagesHaveTwoDecimals() {
        assertEquals("75.50%", CompletionGradient.text(75.5, Locale.US))
        assertEquals("0.00%", CompletionGradient.text(-0.001, Locale.US))
        assertEquals("100.00%", CompletionGradient.text(100.0, Locale.US))
    }

    @Test
    fun hexColorsParseLikeCss() {
        assertEquals(0xFF22C55E.toInt(), HexColor.parse("#22c55e"))
        assertEquals(0xFF22C55E.toInt(), HexColor.parse("22C55E"))
        assertEquals(0xFFFFAA00.toInt(), HexColor.parse("#fa0"))
        assertEquals(0x88FFAA00.toInt(), HexColor.parse("#fa08"))
        // Drawn, but not written: the server stores six digits and expands three.
        assertTrue(HexColor.isWritable("#22c55e"))
        assertTrue(HexColor.isWritable("22C55E"))
        assertTrue(HexColor.isWritable("#fa0"))
        assertFalse(HexColor.isWritable("#fa08"))
        assertFalse(HexColor.isWritable("#22c55e80"))
        assertFalse(HexColor.isWritable("#12345"))
        assertEquals(0x8022C55E.toInt(), HexColor.parse("#22c55e80"))
        assertNull(HexColor.parse("green"))
        assertNull(HexColor.parse("#12345"))
        assertNull(HexColor.parse(""))
        assertNull(HexColor.parse(null))
    }

    @Test
    fun hexColorsRoundTrip() {
        assertEquals("#22c55e", HexColor.string(HexColor.parse("#22C55E")!!))
        val random = HexColor.random(Random(7))
        assertTrue(random, Regex("^#[0-9a-f]{6}$").matches(random))
    }
}
