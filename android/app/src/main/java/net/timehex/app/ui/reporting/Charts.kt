package net.timehex.app.ui.reporting

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.time.LocalDate
import net.timehex.app.format.ClockText
import net.timehex.app.format.CompletionGradient
import net.timehex.app.model.DayRecord
import net.timehex.app.model.HeatmapBucket
import net.timehex.app.model.HourlyHeatmap
import net.timehex.app.time.DayBoundary
import net.timehex.app.ui.LocalIs24HourClock
import net.timehex.app.ui.components.ColorDot
import net.timehex.app.ui.components.HexScore
import net.timehex.app.ui.components.SwitchRow
import net.timehex.app.ui.components.dateFormatter
import net.timehex.app.ui.components.scoreText
import net.timehex.app.ui.theme.TimeHexTheme
import net.timehex.app.ui.theme.bucketColor

private val weekdayInitials = listOf("S", "M", "T", "W", "T", "F", "S")

/** The month as a Sunday-first grid of hexagons, each filled as far as its day got. */
@Composable
fun CalendarMonthGrid(
    days: List<LocalDate>,
    month: LocalDate,
    boundary: DayBoundary,
    record: (LocalDate) -> DayRecord?,
    isLoading: Boolean,
    onSelect: (LocalDate) -> Unit,
) {
    val today = LocalDate.now(boundary.zone)
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            weekdayInitials.forEach {
                Text(
                    it,
                    style = MaterialTheme.typography.labelSmall,
                    color = TimeHexTheme.colors.muted,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.weight(1f).clearAndSetSemantics { },
                )
            }
        }
        days.chunked(7).forEach { week ->
            Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                week.forEach { day ->
                    CalendarDayCell(
                        day, record(day), boundary, day.month == month.month && day.year == month.year, day == today, isLoading,
                        Modifier.weight(1f),
                    ) { onSelect(day) }
                }
            }
        }
    }
}

@Composable
private fun CalendarDayCell(
    day: LocalDate,
    record: DayRecord?,
    boundary: DayBoundary,
    isInMonth: Boolean,
    isToday: Boolean,
    isLoading: Boolean,
    modifier: Modifier,
    onClick: () -> Unit,
) {
    val percentage = record?.totalPercentage
    val colors = TimeHexTheme.colors
    val date = dateFormatter(boundary).format(day.atStartOfDay(boundary.zone))
    val label = buildString {
        append(date)
        if (isToday) append(", today")
        append(percentage?.let { ", goal completion ${CompletionGradient.text(it)}" } ?: ", no goal data")
    }
    // The hexagon is as wide as a seventh of the month, so its number can't grow past it.
    val scale = LocalDensity.current.fontScale
    Column(
        modifier
            .clip(RoundedCornerShape(12.dp))
            .clickable(role = Role.Button, onClick = onClick)
            .semantics(mergeDescendants = true) { contentDescription = label }
            .alpha(if (isInMonth) 1f else 0.35f)
            .padding(vertical = 4.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(1.dp),
    ) {
        BoxWithConstraints(Modifier.fillMaxWidth().clearAndSetSemantics { }, contentAlignment = Alignment.Center) {
            HexScore(percentage, minOf(maxWidth - 2.dp, 60.dp), 4.dp) {
                Text(
                    day.dayOfMonth.toString(),
                    fontSize = (14 * scale.coerceAtMost(1.15f) / scale).sp,
                    lineHeight = (18 * scale.coerceAtMost(1.15f) / scale).sp,
                    fontWeight = if (isToday) FontWeight.ExtraBold else FontWeight.SemiBold,
                    color = if (isToday) colors.onPrimary else colors.highlighted,
                    textAlign = TextAlign.Center,
                    modifier = if (isToday) {
                        Modifier.background(colors.primary, CircleShape).size(26.dp).wrapContentHeight()
                    } else {
                        Modifier
                    },
                )
            }
        }
        Text(
            when {
                percentage != null -> scoreText(percentage)
                isLoading -> "·"
                else -> " "
            },
            style = MaterialTheme.typography.labelSmall.copy(fontFeatureSettings = "tnum"),
            // "100%" in a seventh of a phone's width has no room to grow further.
            fontSize = (12 * scale.coerceAtMost(1.35f) / scale).sp,
            fontWeight = FontWeight.SemiBold,
            color = colors.muted,
            maxLines = 1,
            softWrap = false,
            modifier = Modifier.clearAndSetSemantics { },
        )
    }
}

/** Which bucket ran most in each hour, for the month or split by weekday. */
@Composable
fun HourlyHeatmapGrid(heatmap: HourlyHeatmap) {
    var splitByDay by remember { mutableStateOf(false) }
    var selection by remember { mutableStateOf<HeatmapBucket?>(null) }
    val columns = if (splitByDay) 7 else 1
    val is24Hour = LocalIs24HourClock.current
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        SwitchRow("Split by day", splitByDay, { splitByDay = it })
        if (!heatmap.hasData) {
            Text(
                "No time tracked in this month.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth().padding(vertical = 20.dp),
            )
            return@Column
        }
        Column(
            Modifier.then(if (splitByDay) Modifier.fillMaxWidth() else Modifier.widthIn(max = 220.dp)),
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            Row(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                Box(Modifier.width(52.dp))
                repeat(columns) { column ->
                    Text(
                        if (splitByDay) weekdayInitials[column] else "All",
                        style = MaterialTheme.typography.labelSmall,
                        color = TimeHexTheme.colors.muted,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.weight(1f),
                    )
                }
            }
            for (hour in 0 until 24) {
                val hourLabel = ClockText.hour(hour, is24Hour)
                Row(horizontalArrangement = Arrangement.spacedBy(2.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        hourLabel,
                        style = MaterialTheme.typography.labelSmall,
                        color = TimeHexTheme.colors.muted,
                        textAlign = TextAlign.End,
                        maxLines = 1,
                        modifier = Modifier.width(52.dp).padding(end = 4.dp),
                    )
                    repeat(columns) { column ->
                        val dayIndex = if (splitByDay) column else null
                        val bucket = heatmap.bucket(hour, dayIndex)
                        val description = (dayIndex?.let { "${weekdayInitials[it]} " } ?: "") + "$hourLabel: ${bucket?.name ?: "nothing tracked"}"
                        Box(
                            Modifier
                                .weight(1f)
                                .height(14.dp)
                                .background(bucket?.let { bucketColor(it.color) } ?: TimeHexTheme.colors.inset, RoundedCornerShape(3.dp))
                                .clickable(role = Role.Button) { selection = bucket }
                                .semantics { contentDescription = description },
                        )
                    }
                }
            }
        }
        selection?.let {
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                ColorDot(it.color)
                Text(it.name, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        FlowRow(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            heatmap.buckets.forEach { bucket ->
                Row(horizontalArrangement = Arrangement.spacedBy(5.dp), verticalAlignment = Alignment.CenterVertically) {
                    ColorDot(bucket.color, size = 8.dp)
                    Text(bucket.name, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
    }
}
