package net.timehex.app.ui.reporting

import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.format.TextStyle
import java.util.Locale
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
import net.timehex.app.ui.theme.UserColor
import net.timehex.app.ui.theme.bucketColor
import net.timehex.app.ui.theme.edgeColor

/** A column's day by name, 0 being Sunday as the server counts. "T" is two days to a screen reader. */
internal fun weekdayName(index: Int, locale: Locale, style: TextStyle = TextStyle.FULL_STANDALONE): String =
    DayOfWeek.SUNDAY.plus(index.toLong()).getDisplayName(style, locale)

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
    val locale = LocalConfiguration.current.locales[0]
    Column {
        Row(Modifier.padding(bottom = 4.dp)) {
            repeat(7) {
                Text(
                    weekdayName(it, locale, TextStyle.NARROW_STANDALONE),
                    style = MaterialTheme.typography.labelSmall,
                    color = TimeHexTheme.colors.muted,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.weight(1f).clearAndSetSemantics { },
                )
            }
        }
        days.chunked(7).forEach { week ->
            // No gaps: what separates two days is inside their cells, so a tap always lands on the nearest one.
            Row {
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
            .clickable(role = Role.Button, onClick = onClick)
            .semantics(mergeDescendants = true) { contentDescription = label }
            .padding(1.dp)
            // The days around the month can be opened too, so they are set back by their ground and not faded out.
            .background(if (isInMonth) Color.Transparent else colors.shell, RoundedCornerShape(10.dp))
            .padding(vertical = 5.dp),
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
                    color = when {
                        isToday -> colors.onPrimary
                        isInMonth -> colors.highlighted
                        else -> colors.muted
                    },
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

private data class HourSlot(val hour: Int, val day: Int)

/**
 * Which bucket ran most in each hour, for the month or split by weekday.
 *
 * The whole week's column has room to name its buckets. Split by day it has
 * none, so a tapped hour is named under its row.
 */
@Composable
fun HourlyHeatmapGrid(heatmap: HourlyHeatmap) {
    var splitByDay by remember { mutableStateOf(false) }
    var selection by remember { mutableStateOf<HourSlot?>(null) }
    val is24Hour = LocalIs24HourClock.current
    val locale = LocalConfiguration.current.locales[0]
    // Grows with the text in it, and is never under WCAG's 24.
    val rowHeight = 24.dp * LocalDensity.current.fontScale.coerceAtLeast(1f)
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
        Column(Modifier.fillMaxWidth()) {
            if (splitByDay) {
                Row(Modifier.clearAndSetSemantics { }) {
                    Box(Modifier.width(HOUR_GUTTER))
                    repeat(7) { day ->
                        Text(
                            weekdayName(day, locale, TextStyle.NARROW_STANDALONE),
                            style = MaterialTheme.typography.labelSmall,
                            color = TimeHexTheme.colors.muted,
                            textAlign = TextAlign.Center,
                            modifier = Modifier.weight(1f),
                        )
                    }
                }
            }
            for (hour in 0 until 24) {
                val hourLabel = ClockText.hour(hour, is24Hour)
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        hourLabel,
                        style = MaterialTheme.typography.labelSmall,
                        color = TimeHexTheme.colors.muted,
                        textAlign = TextAlign.End,
                        maxLines = 1,
                        modifier = Modifier.width(HOUR_GUTTER).padding(end = 6.dp).clearAndSetSemantics { },
                    )
                    if (splitByDay) {
                        repeat(7) { day ->
                            val slot = HourSlot(hour, day)
                            val bucket = heatmap.bucket(hour, day)
                            val selected = selection == slot
                            HourCell(
                                bucket,
                                Modifier
                                    .weight(1f)
                                    .height(rowHeight)
                                    .selectable(selected = selected, role = Role.Button) { selection = if (selected) null else slot }
                                    .semantics {
                                        contentDescription = "${weekdayName(day, locale)} $hourLabel: ${bucket?.name ?: "nothing tracked"}"
                                    },
                                selected,
                            )
                        }
                    } else {
                        val bucket = heatmap.bucket(hour)
                        // Written once for a run of hours the bucket holds.
                        val continues = bucket != null && hour > 0 && heatmap.bucket(hour - 1) == bucket
                        HourCell(
                            bucket,
                            Modifier.weight(1f).height(rowHeight).clearAndSetSemantics {
                                contentDescription = "$hourLabel: ${bucket?.name ?: "nothing tracked"}"
                            },
                        ) {
                            if (bucket != null && !continues) {
                                Text(
                                    bucket.name,
                                    style = MaterialTheme.typography.labelSmall,
                                    color = UserColor.inkOn(bucketColor(bucket.color)),
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.padding(horizontal = 8.dp),
                                )
                            }
                        }
                    }
                }
                selection?.takeIf { splitByDay && it.hour == hour }?.let { slot ->
                    HourDetail(heatmap.bucket(slot.hour, slot.day), slot, hourLabel, locale) { selection = it }
                }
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

private val HOUR_GUTTER = 52.dp

@Composable
private fun HourCell(bucket: HeatmapBucket?, modifier: Modifier, selected: Boolean = false, content: @Composable () -> Unit = {}) {
    val shape = RoundedCornerShape(4.dp)
    val colors = TimeHexTheme.colors
    // White on a white panel needs an edge; for most colours it is the colour itself.
    val edge = if (selected) colors.highlighted else bucket?.let { edgeColor(it.color) } ?: Color.Transparent
    Box(
        modifier
            .padding(1.dp)
            .background(bucket?.let { bucketColor(it.color) } ?: colors.inset.copy(alpha = 0.5f), shape)
            .border(if (selected) 2.dp else 1.dp, edge, shape),
        contentAlignment = Alignment.CenterStart,
    ) { content() }
}

/** What the tapped hour holds, with full-size buttons to the days beside it: a cell is as small as a seventh of the width makes it. */
@Composable
private fun HourDetail(bucket: HeatmapBucket?, slot: HourSlot, hourLabel: String, locale: Locale, onSelect: (HourSlot) -> Unit) {
    Row(
        Modifier.fillMaxWidth().padding(vertical = 4.dp).background(TimeHexTheme.colors.shell, RoundedCornerShape(10.dp)),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        DayStep(Icons.AutoMirrored.Filled.KeyboardArrowLeft, slot.day - 1, locale) { onSelect(slot.copy(day = it)) }
        Column(
            Modifier.weight(1f).padding(vertical = 6.dp).semantics(mergeDescendants = true) { },
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                bucket?.let { ColorDot(it.color) }
                Text(bucket?.name ?: "Nothing tracked", style = MaterialTheme.typography.labelLarge, color = TimeHexTheme.colors.highlighted)
            }
            Text(
                "${weekdayName(slot.day, locale)}, $hourLabel",
                style = MaterialTheme.typography.labelSmall,
                color = TimeHexTheme.colors.muted,
            )
        }
        DayStep(Icons.AutoMirrored.Filled.KeyboardArrowRight, slot.day + 1, locale) { onSelect(slot.copy(day = it)) }
    }
}

@Composable
private fun DayStep(icon: ImageVector, day: Int, locale: Locale, onClick: (Int) -> Unit) {
    if (day !in 0..6) {
        Box(Modifier.size(48.dp))
        return
    }
    IconButton(onClick = { onClick(day) }) {
        Icon(icon, contentDescription = weekdayName(day, locale), tint = MaterialTheme.colorScheme.primary)
    }
}
