package net.timehex.app.ui.reporting

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import net.timehex.app.format.CompletionGradient
import net.timehex.app.format.DurationFormatter
import net.timehex.app.model.BucketSlice
import net.timehex.app.model.DayRecord
import net.timehex.app.model.HeatmapBucket
import net.timehex.app.model.HourlyHeatmap
import net.timehex.app.time.DayBoundary
import net.timehex.app.ui.components.ColorDot
import net.timehex.app.ui.components.SwitchRow
import net.timehex.app.ui.components.dateFormatter
import net.timehex.app.ui.theme.TimeHexType
import net.timehex.app.ui.theme.bucketColor
import java.time.LocalDate
import java.time.LocalTime
import java.time.format.DateTimeFormatter
import kotlin.math.roundToInt

private val weekdayInitials = listOf("S", "M", "T", "W", "T", "F", "S")

/** The month as a Sunday-first grid, each day tinted by its completion. */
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
                    color = MaterialTheme.colorScheme.outline,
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
    val fill = percentage?.let { Color(CompletionGradient.argb(it)).copy(alpha = 0.85f) } ?: MaterialTheme.colorScheme.surfaceContainer
    val date = dateFormatter(boundary).format(day.atStartOfDay(boundary.zone))
    val label = buildString {
        append(date)
        if (isToday) append(", today")
        append(percentage?.let { ", goal completion ${CompletionGradient.text(it)}" } ?: ", no goal data")
    }
    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(8.dp),
        color = fill,
        border = if (isToday) androidx.compose.foundation.BorderStroke(2.dp, MaterialTheme.colorScheme.primary) else null,
        modifier = modifier.alpha(if (isInMonth) 1f else 0.35f).clearAndSetSemantics { contentDescription = label },
    ) {
        Column(Modifier.padding(vertical = 8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Text(
                day.dayOfMonth.toString(),
                style = MaterialTheme.typography.labelMedium,
                fontWeight = if (isToday) FontWeight.Bold else FontWeight.Normal,
                color = if (percentage == null) MaterialTheme.colorScheme.onSurface else Color.Black,
            )
            Text(
                when {
                    percentage != null -> percentage.roundToInt().toString()
                    isLoading -> "·"
                    else -> " "
                },
                fontSize = 10.sp,
                fontWeight = FontWeight.SemiBold,
                style = TimeHexType.duration,
                color = if (percentage == null) MaterialTheme.colorScheme.outline else Color.Black.copy(alpha = 0.75f),
                maxLines = 1,
            )
        }
    }
}

/** Which bucket ran most in each hour, for the month or split by weekday. */
@Composable
fun HourlyHeatmapGrid(heatmap: HourlyHeatmap) {
    var splitByDay by remember { mutableStateOf(false) }
    var selection by remember { mutableStateOf<HeatmapBucket?>(null) }
    val columns = if (splitByDay) 7 else 1
    val hourFormat = remember { DateTimeFormatter.ofPattern("h a") }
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
                        color = MaterialTheme.colorScheme.outline,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.weight(1f),
                    )
                }
            }
            for (hour in 0 until 24) {
                val hourLabel = LocalTime.of(hour, 0).format(hourFormat)
                Row(horizontalArrangement = Arrangement.spacedBy(2.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        hourLabel,
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.outline,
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
                                .background(bucket?.let { bucketColor(it.color) } ?: MaterialTheme.colorScheme.surfaceContainer, RoundedCornerShape(3.dp))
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
                    ColorDot(bucket.color, 8.dp)
                    Text(bucket.name, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
    }
}

/** Where a day's time went, by bucket, with a legend of shares. */
@Composable
fun BucketDonutChart(slices: List<BucketSlice>, total: Double) {
    val colors = slices.map { bucketColor(it.color) }
    val description = "Time by bucket: " + slices.joinToString(", ") { "${it.name} ${DurationFormatter.compact(it.duration)}" }
    Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
        Box(Modifier.fillMaxWidth().height(200.dp).clearAndSetSemantics { contentDescription = description }, contentAlignment = Alignment.Center) {
            Canvas(Modifier.size(200.dp).aspectRatio(1f)) {
                val stroke = size.minDimension * 0.19f
                val inset = stroke / 2
                val arcSize = Size(size.width - stroke, size.height - stroke)
                val sum = slices.sumOf { it.duration }.takeIf { it > 0 } ?: return@Canvas
                val gap = if (slices.size > 1) 1.5f else 0f
                var angle = -90f
                slices.forEachIndexed { index, slice ->
                    val sweep = (slice.duration / sum * 360).toFloat()
                    drawArc(colors[index], angle + gap / 2, (sweep - gap).coerceAtLeast(0.5f), false, Offset(inset, inset), arcSize, style = Stroke(stroke))
                    angle += sweep
                }
            }
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Text(DurationFormatter.compact(total), style = TimeHexType.duration, fontWeight = FontWeight.SemiBold)
                Text("tracked", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            slices.forEach { slice ->
                Row(
                    Modifier.semantics(mergeDescendants = true) { },
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    ColorDot(slice.color)
                    Text(slice.name, style = MaterialTheme.typography.bodyMedium, maxLines = 1, modifier = Modifier.weight(1f))
                    Text(
                        if (total > 0) "${(slice.duration / total * 100).roundToInt()}%" else "0%",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.outline,
                    )
                    Text(DurationFormatter.compact(slice.duration), style = TimeHexType.duration, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
    }
}
