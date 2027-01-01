package net.timehex.app

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.graphics.luminance
import net.timehex.app.model.CurrentFlow
import net.timehex.app.model.EntryFillType
import net.timehex.app.model.GoalStatusValue
import net.timehex.app.time.DayBoundary
import net.timehex.app.ui.components.DayBandBlock
import net.timehex.app.ui.components.DayBandLayout
import net.timehex.app.ui.components.GoalBarLayout
import net.timehex.app.ui.components.GoalTarget
import net.timehex.app.ui.components.goalStanding
import net.timehex.app.ui.reporting.weekdayName
import net.timehex.app.ui.theme.Palette
import net.timehex.app.ui.theme.TimeHexColors
import net.timehex.app.ui.theme.UserColor
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.ZoneId
import java.time.format.TextStyle
import java.util.Locale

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
    fun secondaryTextIsReadableOnABucketsTint() = modes.forEach { colors ->
        val tint = if (colors.isDark) Palette.Emerald.darkTint else Palette.Emerald.lightTint
        listOf(Color.White, Color.Black, Color.Yellow, Color.Blue).forEach {
            val ground = it.copy(alpha = tint).compositeOver(colors.panel)
            assertTrue("$it, dark ${colors.isDark}", contrast(colors.text, ground) >= 4.5f)
        }
    }

    @Test
    fun theHourlyColumnsStartOnSundayInEveryLocale() {
        assertEquals("Sunday", weekdayName(0, Locale.UK))
        assertEquals("Saturday", weekdayName(6, Locale.US))
        assertEquals("Dienstag", weekdayName(2, Locale.GERMANY))
        // In Chinese every full name starts with the same character.
        assertEquals(7, (0..6).map { weekdayName(it, Locale.CHINA, TextStyle.NARROW_STANDALONE) }.toSet().size)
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

        // A gap under a minute is never "0m", and a minimum of zero is none.
        assertEquals("20s short", goalStanding(GoalStatusValue.Fail, 3_580.0, 3_600.0, null))
        assertEquals("1s over", goalStanding(GoalStatusValue.Over, 3_600.4, null, 3_600.0))
        assertEquals(" of 1h max", GoalTarget.suffix(0.0, 3_600.0))
        assertEquals(", no target", GoalTarget.suffix(0.0, null))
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
    fun aTouchPicksTheLaneUnderItAndTheNearestBlockWithinReach() {
        val blocks = listOf(block(1, 0, 100), block(2, 200, 400), block(3, 220, 380))
        fun touch(x: Float, y: Float) = DayBandLayout.hit(blocks, x, y, 16f) { it.start.epochSecond.toFloat()..it.end.epochSecond.toFloat() }
        assertEquals(2, touch(300f, 0.2f))
        assertEquals(3, touch(300f, 0.8f))
        assertEquals(1, touch(110f, 0.9f))
        assertEquals(null, touch(150f, 0.5f))
        // Just past the short one, still in its lane.
        assertEquals(3, touch(385f, 0.8f))
    }

    @Test
    fun theRunningBlockFollowsTheAccountsRuleForMidnight() {
        val start = Instant.parse("2026-12-30T23:00:00Z")
        val midnight = Instant.parse("2026-12-31T00:00:00Z")
        val now = Instant.parse("2026-12-31T07:00:00Z")
        val flow = CurrentFlow(isRunning = true, startTime = start.epochSecond.toDouble())
        assertEquals(start, DayBandBlock.of(flow, midnight, now, EntryFillType.EndTime)?.start)
        assertEquals(midnight, DayBandBlock.of(flow, midnight, now, EntryFillType.SplitTime)?.start)
        assertEquals(null, DayBandBlock.of(flow, midnight, now, EntryFillType.StartTime))
    }

    @Test
    fun aPastDayTakesItsClockFromATimeThatIsOnIt() {
        val newYork = ZoneId.of("America/New_York")
        val losAngeles = ZoneId.of("America/Los_Angeles")
        val overnight = DayBandBlock(
            1, Instant.parse("2026-06-09T13:00:00Z"), Instant.parse("2026-06-10T16:00:00Z"), "WRK", "Work", null, null, newYork, losAngeles,
        )
        assertEquals(losAngeles, DayBandLayout.zone(listOf(overnight), "2026-06-10"))
        assertEquals(newYork, DayBandLayout.zone(listOf(overnight), "2026-06-09"))
        assertEquals(null, DayBandLayout.zone(listOf(block(2, 0, 100)), "1970-01-01"))

        val untilMidnight = overnight.copy(start = Instant.parse("2026-06-10T03:00:00Z"), end = Instant.parse("2026-06-11T04:00:00Z"), endZone = newYork)
        assertEquals(newYork, DayBandLayout.zone(listOf(untilMidnight), "2026-06-10"))
    }

    @Test
    fun theHourLinesStayOnTheClockThroughAClockChange() {
        val boundary = DayBoundary(ZoneId.of("Europe/London"))
        val start = checkNotNull(boundary.date("2026-03-29"))
        val hours = DayBandLayout.hours(start, boundary.startOfNextDay(start), boundary)
        assertEquals(listOf(6, 12, 18), hours.map { it.second })
        assertEquals(start.plusSeconds(5 * 3_600), hours.first().first)

        // The Azores go from 1:00 back to midnight, which is not an hour to mark.
        val azores = DayBoundary(ZoneId.of("Atlantic/Azores"))
        val twice = checkNotNull(azores.date("2026-10-25"))
        assertEquals(listOf(6, 12, 18), DayBandLayout.hours(twice, azores.startOfNextDay(twice), azores).map { it.second })
    }
}
