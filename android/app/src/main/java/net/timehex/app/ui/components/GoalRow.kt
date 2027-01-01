package net.timehex.app.ui.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Remove
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import net.timehex.app.format.DurationFormatter
import net.timehex.app.model.DayGoalStatus
import net.timehex.app.model.GoalProgress
import net.timehex.app.model.GoalStatusValue
import net.timehex.app.ui.theme.TimeHexTheme

/**
 * Describes a goal's window in words, after the time tracked toward it. A
 * minimum of zero is none (a new goal starts with it); a maximum of zero is a cap.
 */
object GoalTarget {
    fun suffix(minimum: Double?, maximum: Double?): String = describe(minimum?.takeIf { it > 0 }, maximum)

    private fun describe(minimum: Double?, maximum: Double?): String = when {
        minimum != null && minimum == maximum -> " of exactly ${DurationFormatter.readable(minimum)}"
        minimum != null && maximum != null -> " of ${DurationFormatter.readable(minimum)} to ${DurationFormatter.readable(maximum)}"
        minimum != null -> " of ${DurationFormatter.readable(minimum)}"
        maximum != null -> " of ${DurationFormatter.readable(maximum)} max"
        // A goal can leave a day without a target (weekends, say).
        else -> ", no target"
    }
}

/** A goal's standing in a few words, as the web puts it. */
fun goalStanding(status: GoalStatusValue, duration: Double, minimum: Double?, maximum: Double?): String = when {
    status == GoalStatusValue.Complete -> "Met"
    maximum != null && duration > maximum -> "${DurationFormatter.gap(duration - maximum)} over"
    minimum != null && minimum > 0 -> "${DurationFormatter.gap(minimum - duration)} ${if (status == GoalStatusValue.Fail) "short" else "to go"}"
    else -> "Open"
}

/**
 * How a goal's bar is drawn: how much of the track is filled, and where the
 * minimum and the maximum fall on it. The track runs a little past a maximum,
 * so a day that goes over it shows by how much.
 */
data class GoalBarLayout(val fill: Double, val marks: List<Double>) {
    companion object {
        fun of(duration: Double, minimum: Double?, maximum: Double?): GoalBarLayout {
            val scale = maxOf(duration, maximum?.let { it * 1.15 } ?: minimum ?: 0.0, 1.0)
            val marks = listOfNotNull(minimum, maximum).distinct().filter { it > 0 && it < scale }.map { it / scale }
            return GoalBarLayout((duration.coerceAtLeast(0.0) / scale).coerceAtMost(1.0), marks)
        }
    }
}

/** Today's progress, from `goal/progress`. */
@Composable
fun GoalRow(goal: GoalProgress, modifier: Modifier = Modifier) {
    GoalRow(goal.code, goal.name, goal.color, goal.status, goal.duration, goal.min, goal.max, goal.asteriskReason, modifier)
}

/** A specific day's outcome, from `composite/day`. */
@Composable
fun GoalRow(goal: DayGoalStatus, modifier: Modifier = Modifier) {
    GoalRow(goal.code, goal.name, goal.color, goal.status, goal.duration, goal.min, goal.max, goal.asteriskReason, modifier)
}

/**
 * One goal's standing: how far its bar has got, against its limits, and what
 * that means in words. `asteriskReason` says why this day's limits differ from
 * the goal's own; the web keeps it in a tooltip, and a phone has no hover.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun GoalRow(
    code: String,
    name: String,
    colorHex: String?,
    status: GoalStatusValue,
    duration: Double,
    minimum: Double?,
    maximum: Double?,
    asteriskReason: String?,
    modifier: Modifier,
) {
    val colors = TimeHexTheme.colors
    val standing = goalStanding(status, duration, minimum, maximum)
    val target = GoalTarget.suffix(minimum, maximum)
    val (icon, tint) = when (status) {
        GoalStatusValue.Complete -> Icons.Default.Check to colors.primary
        GoalStatusValue.Incomplete -> Icons.Default.Remove to colors.muted
        else -> Icons.Default.Close to colors.error
    }
    val phrase = when (status) {
        GoalStatusValue.Complete -> null
        GoalStatusValue.Over -> "over the maximum"
        GoalStatusValue.Fail -> "missed"
        GoalStatusValue.Incomplete -> "in progress"
    }
    val spoken = listOfNotNull(name, DurationFormatter.readable(duration) + target, standing, phrase, asteriskReason).joinToString(", ")
    val layout = GoalBarLayout.of(duration, minimum, maximum)
    val density = LocalDensity.current
    val stacked = density.fontScale >= STACKING_FONT_SCALE
    val narrow = with(density) { LocalWindowInfo.current.containerSize.width.toDp() < 340.dp }

    val title: @Composable (Modifier) -> Unit = {
        Text(name, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.SemiBold, color = colors.highlighted, modifier = it)
    }
    val state: @Composable () -> Unit = {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(3.dp)) {
            Text(standing, style = MaterialTheme.typography.labelMedium, color = tint, maxLines = 1)
            Icon(icon, contentDescription = null, tint = tint, modifier = Modifier.size(15.dp))
        }
    }
    val amount: @Composable () -> Unit = {
        Text(
            buildAnnotatedString {
                withStyle(SpanStyle(colors.highlighted, fontWeight = FontWeight.Bold)) { append(DurationFormatter.readable(duration)) }
                append(target)
            },
            style = MaterialTheme.typography.bodySmall.copy(fontFeatureSettings = "tnum"),
            color = colors.muted,
        )
    }
    val reason: @Composable () -> Unit = {
        asteriskReason?.let { Text("* $it", style = MaterialTheme.typography.labelSmall, color = colors.muted) }
    }

    val described = modifier.fillMaxWidth().padding(vertical = 12.dp).clearAndSetSemantics { contentDescription = spoken }
    Column(described, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        if (stacked) {
            FlowRow(
                Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalArrangement = Arrangement.spacedBy(6.dp),
                itemVerticalAlignment = Alignment.CenterVertically,
            ) {
                BucketChip(code, colorHex, size = ChipSize.Compact)
                state()
            }
            title(Modifier.fillMaxWidth())
        } else {
            Row(
                Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                ChipColumn(code, colorHex)
                title(Modifier.weight(1f))
                state()
            }
        }

        if (stacked || narrow) {
            Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                UserColorBar(colorHex, layout.fill, marks = layout.marks)
                amount()
            }
        } else {
            Row(
                Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                UserColorBar(colorHex, layout.fill, Modifier.weight(1f), layout.marks)
                amount()
            }
        }

        reason()
    }
}
