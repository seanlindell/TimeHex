package net.timehex.app.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import java.time.Duration
import java.time.Instant
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import net.timehex.app.time.DayBoundary
import net.timehex.app.format.ClockText
import net.timehex.app.format.DurationFormatter
import net.timehex.app.model.CurrentFlow
import net.timehex.app.model.Entry
import net.timehex.app.model.EntryFillType
import net.timehex.app.ui.LocalIs24HourClock
import net.timehex.app.ui.theme.TimeHexTheme
import net.timehex.app.ui.theme.TimeHexType
import net.timehex.app.ui.theme.UserColor
import androidx.compose.runtime.CompositionLocalProvider
import java.time.ZoneId
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.LayoutDirection
import java.time.format.DateTimeFormatter
import net.timehex.app.ui.theme.bucketColor

/** A stretch of a day in one bucket's colour. */
data class DayBandBlock(
    val id: Int,
    val start: Instant,
    val end: Instant,
    val code: String,
    val name: String,
    val note: String?,
    val colorHex: String?,
    /** The account's zone at each end, as the entry's row reads it. Null is today's zone. */
    val startZone: ZoneId? = null,
    val endZone: ZoneId? = null,
) {
    val seconds: Double get() = (end.toEpochMilli() - start.toEpochMilli()) / 1000.0

    fun startText(clock: DateTimeFormatter): String = clock.withZone(startZone ?: clock.zone).format(start)

    fun endText(clock: DateTimeFormatter): String = clock.withZone(endZone ?: clock.zone).format(end)

    companion object {
        fun of(entry: Entry) = DayBandBlock(
            entry.id, entry.ownedStart, entry.ownedEnd, entry.timeBucketCode ?: "—", entry.timeBucketName ?: "No bucket",
            entry.description?.takeIf { it.isNotEmpty() }, entry.timeBucketColor, zoneOrNull(entry.ownedStartZone), zoneOrNull(entry.ownedEndZone),
        )

        /**
         * The part of the running timer that is today's, by the account's rule for entries that
         * cross midnight, so the band agrees with the total above it. No entry has its id: the
         * server's start at 1.
         */
        fun of(flow: CurrentFlow, dayStart: Instant, now: Instant, fillType: EntryFillType): DayBandBlock? {
            val owned = flow.ownedElapsed(now, dayStart, fillType)
            if (!flow.isRunning || owned <= 0) return null
            val start = now.minusMillis((owned * 1000).toLong())
            return DayBandBlock(
                0, start, now, flow.timeBucketCode ?: "—", flow.timeBucketName ?: "No bucket",
                flow.description?.takeIf { it.isNotEmpty() }, flow.timeBucketColor,
            )
        }
    }
}

/** Where the band puts things. */
object DayBandLayout {
    /**
     * The clock a past day was tracked by, also after the account moved: the zone of the first start or end
     * that falls on the day in its own zone. An entry can begin the day before, in a zone the day never had.
     */
    fun zone(blocks: List<DayBandBlock>, dayKey: String): ZoneId? = blocks.sortedBy { it.start }
        // An end at midnight closes the day before it.
        .flatMap { listOf(it.start to it.startZone, maxOf(it.start, it.end.minusSeconds(1)) to it.endZone) }
        .firstOrNull { (instant, zone) -> zone != null && DayBoundary(zone).dayKey(instant) == dayKey }?.second

    data class Lane(val index: Int, val count: Int)

    /** Less than this is two clock times touching, not two things at once. */
    private const val TOUCHING_MILLIS = 60_000L

    /** Blocks that share time each get a lane of their own, so neither hides the other. */
    fun lanes(blocks: List<DayBandBlock>): Map<Int, Lane> {
        val placed = mutableMapOf<Int, Lane>()
        val stretch = mutableListOf<Pair<Int, Int>>()
        val freeAt = mutableListOf<Instant>()
        fun finish() {
            stretch.forEach { (id, lane) -> placed[id] = Lane(lane, freeAt.size) }
            stretch.clear()
            freeAt.clear()
        }
        for (block in blocks.sortedWith(compareBy<DayBandBlock> { it.start }.thenByDescending { it.end })) {
            fun isFree(end: Instant) = end.toEpochMilli() - block.start.toEpochMilli() < TOUCHING_MILLIS
            if (freeAt.all(::isFree)) finish()
            val lane = freeAt.indexOfFirst(::isFree)
            if (lane < 0) freeAt += block.end else freeAt[lane] = maxOf(freeAt[lane], block.end)
            stretch += block.id to (if (lane < 0) freeAt.lastIndex else lane)
        }
        finish()
        return placed
    }

    /**
     * The block under a finger, or the nearest within reach of it: a short entry can be two pixels
     * wide. The lane under the finger comes first, so a long block beside it doesn't win.
     */
    fun hit(blocks: List<DayBandBlock>, x: Float, y: Float, reach: Float, bounds: (DayBandBlock) -> ClosedFloatingPointRange<Float>): Int? {
        val lanes = lanes(blocks)
        fun gap(at: Float, start: Float, end: Float) = maxOf(start - at, at - end, 0f)
        return blocks
            .map { block ->
                val lane = lanes[block.id] ?: Lane(0, 1)
                val across = bounds(block).let { gap(x, it.start, it.endInclusive) }
                Triple(block.id, across, gap(y, lane.index.toFloat() / lane.count, (lane.index + 1f) / lane.count))
            }
            .filter { it.second < reach }
            .minWithOrNull(compareBy({ it.third }, { it.second }))
            ?.first
    }

    /**
     * The instants of the day's sixth hours (6, 12 and 18), counted by quarters
     * of an hour: a clock change moves the full hours off the ones from midnight.
     */
    fun hours(start: Instant, end: Instant, boundary: DayBoundary): List<Pair<Instant, Int>> =
        generateSequence(start.plusSeconds(900)) { it.plusSeconds(900) }
            .takeWhile { it < end }
            .map { it to boundary.zoned(it) }
            .filter { (_, local) -> local.minute == 0 && local.hour > 0 && local.hour % 6 == 0 }
            .map { (instant, local) -> instant to local.hour }
            .toList()
}

private val bandHeight = 64.dp

/**
 * A day's 24 hours as one strip, each entry where it happened, in its bucket's
 * colour.
 *
 * A picture of the list under it. Touching it, or sliding a finger along it,
 * names the block under the finger. TalkBack gets one sentence, since the
 * entries themselves are in the list.
 */
@Composable
fun DayBand(blocks: List<DayBandBlock>, day: Instant, boundary: DayBoundary, now: Instant, modifier: Modifier = Modifier) {
    val dayStart = boundary.startOfDay(day)
    val dayEnd = boundary.startOfNextDay(day)
    val from = minOf(dayStart, blocks.minOfOrNull { it.start } ?: dayStart)
    val to = maxOf(dayEnd, blocks.maxOfOrNull { it.end } ?: dayEnd)
    fun position(instant: Instant) =
        Duration.between(from, instant).toMillis().toFloat() / Duration.between(from, to).toMillis().coerceAtLeast(1)

    var selected by remember { mutableStateOf<Int?>(null) }
    val haptics = LocalHapticFeedback.current
    val clock = clockFormatter(boundary)
    val is24Hour = LocalIs24HourClock.current
    val colors = TimeHexTheme.colors
    val hours = remember(dayStart, dayEnd, boundary) { DayBandLayout.hours(dayStart, dayEnd, boundary) }
    val lanes = remember(blocks) { DayBandLayout.lanes(blocks) }
    val shape = RoundedCornerShape(14.dp)
    val spoken = if (blocks.isEmpty()) {
        "Timeline: nothing tracked"
    } else {
        "Timeline of ${if (blocks.size == 1) "1 entry" else "${blocks.size} entries"}, " +
            "from ${blocks.minBy { it.start }.startText(clock)} to ${blocks.maxBy { it.end }.endText(clock)}"
    }

    Column(modifier.clearAndSetSemantics { contentDescription = spoken }, verticalArrangement = Arrangement.spacedBy(6.dp)) {
        // Time runs left to right in every language; so do the touches on it.
        CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                BoxWithConstraints(Modifier.fillMaxWidth()) {
                    val width = maxWidth
                    val reach = with(LocalDensity.current) { 16.dp.toPx() }
                    Box(
                        Modifier
                            .fillMaxWidth()
                            .height(bandHeight)
                            .clip(shape)
                            .background(colors.inset.copy(alpha = 0.55f))
                            .border(1.dp, colors.border, shape)
                            .pointerInput(blocks) {
                                fun hit(at: Offset): Int? = DayBandLayout.hit(blocks, at.x, at.y / size.height, reach) {
                                    val start = position(it.start) * size.width
                                    start..maxOf(position(it.end) * size.width, start + 2.dp.toPx())
                                }
                                fun select(id: Int?) {
                                    if (id == selected) return
                                    selected = id
                                    haptics.performHapticFeedback(HapticFeedbackType.SegmentTick)
                                }
                                coroutineScope {
                                    launch { detectTapGestures { tap -> select(hit(tap).takeIf { it != selected }) } }
                                    launch { detectHorizontalDragGestures { change, _ -> hit(change.position)?.let(::select) } }
                                }
                            },
                    ) {
                        hours.forEach { (instant, _) ->
                            Box(Modifier.offset(x = width * position(instant)).width(1.dp).fillMaxHeight().background(colors.border))
                        }
                        blocks.forEach { block ->
                            val lane = lanes[block.id] ?: DayBandLayout.Lane(0, 1)
                            val blockWidth = (width * (position(block.end) - position(block.start)) - 1.5.dp).coerceAtLeast(2.dp)
                            val laneHeight = bandHeight / lane.count
                            Box(
                                Modifier
                                    .offset(x = width * position(block.start), y = laneHeight * lane.index)
                                    .width(blockWidth)
                                    .height(if (lane.count == 1) laneHeight else laneHeight - 1.5.dp)
                                    .alpha(if (selected == null || selected == block.id) 1f else 0.35f)
                                    .background(bucketColor(block.colorHex))
                                    .clipToBounds(),
                                contentAlignment = Alignment.BottomStart,
                            ) { if (blockWidth > 46.dp) BlockLabel(block, showsTime = lane.count == 1 && blockWidth > 62.dp) }
                        }
                        if (now in from..to) {
                            Box(Modifier.offset(x = width * position(now) - 1.dp).width(2.dp).fillMaxHeight().background(colors.highlighted))
                        }
                    }
                }
                BoxWithConstraints(Modifier.fillMaxWidth()) {
                    hours.forEach { (instant, hour) ->
                        Text(
                            ClockText.hour(hour, is24Hour),
                            style = MaterialTheme.typography.labelSmall,
                            color = colors.muted,
                            maxLines = 1,
                            modifier = Modifier.offset(x = maxWidth * position(instant)).centredOnStart(),
                        )
                    }
                }
            }
        }
        blocks.firstOrNull { it.id == selected }?.let { block ->
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                ColorDot(block.colorHex, modifier = Modifier.padding(top = 4.dp))
                Column(Modifier.weight(1f)) {
                    Text(
                        block.note ?: block.name,
                        style = MaterialTheme.typography.labelMedium,
                        color = colors.highlighted,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Text("${block.startText(clock)} – ${block.endText(clock)}", style = MaterialTheme.typography.labelSmall, color = colors.muted)
                }
                Text(DurationFormatter.compact(block.seconds), style = TimeHexType.duration, color = colors.highlighted)
            }
        }
    }
}

/** Text in a block keeps its size: the block is a picture whose height doesn't grow. */
@Composable
private fun BlockLabel(block: DayBandBlock, showsTime: Boolean) {
    val scale = LocalDensity.current.fontScale
    val ink = UserColor.inkOn(bucketColor(block.colorHex))
    Column(Modifier.padding(horizontal = 6.dp, vertical = 5.dp)) {
        Text(
            block.code, style = TimeHexType.codeCompact, fontSize = (13 / scale).sp, lineHeight = (16 / scale).sp,
            color = ink, maxLines = 1, softWrap = false,
        )
        if (showsTime) {
            Text(
                DurationFormatter.compact(block.seconds), style = TimeHexType.duration, fontSize = (10.5f / scale).sp,
                lineHeight = (13 / scale).sp, color = ink, maxLines = 1, softWrap = false,
            )
        }
    }
}

private fun Modifier.centredOnStart() = layout { measurable, constraints ->
    val placeable = measurable.measure(constraints.copy(minWidth = 0, maxWidth = Constraints.Infinity))
    layout(0, placeable.height) { placeable.place(-placeable.width / 2, 0) }
}
