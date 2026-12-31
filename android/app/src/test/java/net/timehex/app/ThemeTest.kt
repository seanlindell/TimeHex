package net.timehex.app

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import net.timehex.app.model.GoalStatusValue
import net.timehex.app.time.DayBoundary
import net.timehex.app.ui.components.DayBandBlock
import net.timehex.app.ui.components.DayBandLayout
import net.timehex.app.ui.components.GoalBarLayout
import net.timehex.app.ui.components.GoalTarget
import net.timehex.app.ui.components.goalStanding
import net.timehex.app.ui.theme.Palette
import net.timehex.app.ui.theme.TimeHexColors
import net.timehex.app.ui.theme.UserColor
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.ZoneId

/** The colours text is read in, and the arithmetic behind the goal rows and the day band. */
class ThemeTest {
    private fun contrast(one: Color, other: Color): Float {
        val (dark, light) = listOf(one.luminance(), other.luminance()).sorted()
        return (light + 0.05f) / (dark + 0.05f)
    }

    private val modes = listOf(false, true).map { TimeHexColors(Palette.Emerald, isDark = it) }

    @Test
    fun textAndButtonsAreReadableInBothModes() = modes.forEach { colors ->
        with(colors) {
            listOf(highlighted, text, muted, primary, error, warning, success).forEach { text ->
                listOf(panel, shell).forEach { assertTrue("$text on $it, dark $isDark", contrast(text, it) >= 4.5f) }
            }
            assertTrue(contrast(onPrimary, primary) >= 4.5f)
            assertTrue(contrast(onError, error) >= 4.5f)
        }
    }

    @Test
    fun aPickedColourReadsAsTextOnAPanel() = modes.forEach { colors ->
        listOf(
            Color.White, Color.Black, Color.Gray, Color.Red, Color.Yellow, Color.Green, Color.Cyan, Color.Blue, Color.Magenta,
        ).forEach {
            assertTrue("$it, dark ${colors.isDark}", contrast(UserColor.ink(it, colors.isDark), colors.panel) >= 4.5f)
        }
    }

    @Test
    fun anOutlineMovesOnlyWhereItWouldDisappear() {
        val blue = Color(0xFF2563EB)
        assertEquals(blue, UserColor.edge(blue, dark = false))
        assertEquals(blue, UserColor.edge(blue, dark = true))
        assertTrue(UserColor.edge(Color.White, dark = false).luminance() < 0.75f)
        assertTrue(UserColor.edge(Color.Black, dark = true).luminance() > 0.03f)
    }

    @Test
    fun aGoalsStandingIsInTheWebsWords() {
        assertEquals("Met", goalStanding(GoalStatusValue.Complete, 100.0, 60.0, null))
        assertEquals("1h short", goalStanding(GoalStatusValue.Fail, 10_800.0, 14_400.0, null))
        assertEquals("4h to go", goalStanding(GoalStatusValue.Incomplete, 0.0, 14_400.0, null))
        assertEquals("1h over", goalStanding(GoalStatusValue.Over, 7_200.0, null, 3_600.0))
        assertEquals("Open", goalStanding(GoalStatusValue.Incomplete, 7_200.0, null, null))

        assertEquals(" of 4h", GoalTarget.suffix(14_400.0, null))
        assertEquals(" of 7h to 9h", GoalTarget.suffix(25_200.0, 32_400.0))
        assertEquals(" of 1h 30m max", GoalTarget.suffix(null, 5_400.0))
        assertEquals(" of exactly 1h", GoalTarget.suffix(3_600.0, 3_600.0))
        assertEquals(", no target", GoalTarget.suffix(null, null))
    }

    @Test
    fun aBarLeavesRoomPastTheMaximumAndMarksEachLimit() {
        val window = GoalBarLayout.of(3_600.0, 3_600.0, 7_200.0)
        assertEquals(3_600 / (7_200 * 1.15), window.fill, 1e-9)
        assertEquals(2, window.marks.size)

        // A minimum on its own is the end of the bar, which needs no mark.
        assertTrue(GoalBarLayout.of(1_800.0, 3_600.0, null).marks.isEmpty())
        assertEquals(listOf(0.5), GoalBarLayout.of(7_200.0, 3_600.0, null).marks)
        assertEquals(0.0, GoalBarLayout.of(0.0, null, null).fill, 0.0)
    }

    private fun block(id: Int, start: Long, end: Long) =
        DayBandBlock(id, Instant.ofEpochSecond(start), Instant.ofEpochSecond(end), "WRK", "Work", null, null)

    @Test
    fun blocksAtTheSameTimeGetLanesAndBlocksThatOnlyTouchDoNot() {
        val lanes = DayBandLayout.lanes(listOf(block(1, 0, 3_600), block(2, 3_600, 7_200), block(3, 5_400, 9_000)))
        assertEquals(DayBandLayout.Lane(0, 1), lanes[1])
        assertEquals(DayBandLayout.Lane(0, 2), lanes[2])
        assertEquals(DayBandLayout.Lane(1, 2), lanes[3])
    }

    @Test
    fun theHourLinesStayOnTheClockThroughAClockChange() {
        val boundary = DayBoundary(ZoneId.of("Europe/London"))
        val start = checkNotNull(boundary.date("2026-03-29"))
        val hours = DayBandLayout.hours(start, boundary.startOfNextDay(start), boundary)
        assertEquals(listOf(6, 12, 18), hours.map { it.second })
        assertEquals(start.plusSeconds(5 * 3_600), hours.first().first)
    }
}
