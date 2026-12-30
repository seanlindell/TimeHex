package net.timehex.app.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Remove
import androidx.compose.material.icons.filled.WarningAmber
import androidx.compose.material.icons.filled.WifiOff
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import net.timehex.app.api.ApiError
import net.timehex.app.format.ClockText
import net.timehex.app.format.CompletionGradient
import net.timehex.app.format.DurationFormatter
import net.timehex.app.model.Entry
import net.timehex.app.model.GoalStatusValue
import net.timehex.app.time.DayBoundary
import net.timehex.app.ui.LocalIs24HourClock
import net.timehex.app.ui.theme.TimeHexTheme
import net.timehex.app.ui.theme.TimeHexType
import net.timehex.app.ui.theme.bucketColor
import net.timehex.app.ui.theme.parsedColor
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle

enum class ChipSize { Regular, Compact }

/** A bucket's code in its colour: the web's chip. */
@Composable
fun BucketChip(code: String, colorHex: String?, modifier: Modifier = Modifier, size: ChipSize = ChipSize.Regular) {
    val color = bucketColor(colorHex)
    val shape = RoundedCornerShape(8.dp)
    Text(
        code,
        style = if (size == ChipSize.Regular) TimeHexType.code else MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.Bold),
        color = color,
        maxLines = 1,
        modifier = modifier
            .background(color.copy(alpha = 0.13f), shape)
            .border(1.dp, color.copy(alpha = 0.35f), shape)
            .padding(
                if (size == ChipSize.Regular) PaddingValues(horizontal = 10.dp, vertical = 6.dp) else PaddingValues(horizontal = 7.dp, vertical = 3.dp),
            ),
    )
}

@Composable
fun TagChip(code: String, colorHex: String?, modifier: Modifier = Modifier) {
    val color = bucketColor(colorHex)
    Text(
        code,
        style = MaterialTheme.typography.labelSmall,
        color = color,
        maxLines = 1,
        modifier = modifier.background(color.copy(alpha = 0.13f), CircleShape).padding(horizontal = 7.dp, vertical = 2.dp),
    )
}

@Composable
fun ColorDot(colorHex: String?, size: Dp = 10.dp) {
    Box(Modifier.size(size).background(bucketColor(colorHex), CircleShape))
}

/** Shown while the app knows it can't reach the server. */
@Composable
fun OfflineBanner(hasCachedData: Boolean, modifier: Modifier = Modifier) {
    Row(modifier.fillMaxWidth().padding(vertical = 4.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Icon(Icons.Default.WifiOff, contentDescription = null, tint = TimeHexTheme.colors.over)
        Column {
            Text("You're offline", style = MaterialTheme.typography.titleSmall)
            Text(
                if (hasCachedData) {
                    "Showing what TimeHex loaded last. Changes can't be saved until you reconnect."
                } else {
                    "TimeHex will load your day as soon as you're back online."
                },
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}

@Composable
fun LoadErrorBanner(error: ApiError, modifier: Modifier = Modifier, retry: () -> Unit) {
    Row(
        modifier.fillMaxWidth().padding(vertical = 4.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Icons.Default.WarningAmber, contentDescription = null, tint = TimeHexTheme.colors.over)
        Text(
            error.userMessage,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.weight(1f),
        )
        TextButton(onClick = retry) { Text("Retry") }
    }
}

/** The banner every data screen leads with: offline beats a load error. */
@Composable
fun StatusBanner(isOffline: Boolean, hasLoaded: Boolean, error: ApiError?, retry: () -> Unit) {
    when {
        isOffline -> OfflineBanner(hasLoaded)
        error != null -> LoadErrorBanner(error, retry = retry)
    }
}

/** The current time, ticking every `periodMillis`, for timers and totals. */
@Composable
fun rememberNow(periodMillis: Long = 1000): Instant {
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(periodMillis) {
        while (true) {
            now = System.currentTimeMillis()
            delay(periodMillis - now % periodMillis)
        }
    }
    return Instant.ofEpochMilli(now)
}

@Composable
fun ElapsedTimerText(start: Instant, modifier: Modifier = Modifier) {
    val now = rememberNow()
    val elapsed = (now.toEpochMilli() - start.toEpochMilli()) / 1000.0
    Text(
        DurationFormatter.string(elapsed, alwaysShowHours = true),
        style = TimeHexType.timer,
        maxLines = 1,
        modifier = modifier.semantics { contentDescription = "Elapsed time ${DurationFormatter.compact(elapsed)}" },
    )
}

/** "+1"-style markers for an entry that ends on another day. */
object DayOffsetMarker {
    fun text(offset: Long): String? = when {
        offset == 0L -> null
        offset > 0 -> "+$offset"
        else -> "$offset"
    }

    fun appended(range: String, offset: Long) = text(offset)?.let { "$range $it" } ?: range

    fun spoken(range: String, offset: Long) = when {
        offset == 0L -> range
        offset == 1L -> "$range, next day"
        offset == -1L -> "$range, previous day"
        offset > 1 -> "$range, $offset days later"
        else -> "$range, ${-offset} days earlier"
    }
}

/** Times of day in the account's zone, on the clock this part of the screen uses. */
@Composable
fun clockFormatter(boundary: DayBoundary): DateTimeFormatter = ClockText.formatter(LocalIs24HourClock.current, boundary.zone)

fun dateFormatter(boundary: DayBoundary, style: FormatStyle = FormatStyle.MEDIUM): DateTimeFormatter =
    DateTimeFormatter.ofLocalizedDate(style).withZone(boundary.zone)

/** Each end uses the account zone at that instant. Older servers omit the zones. */
internal class EntryTimeRange(entry: Entry, clock: DateTimeFormatter) {
    private fun zone(name: String?, fallback: ZoneId): ZoneId = name?.let { runCatching { ZoneId.of(it) }.getOrNull() } ?: fallback

    private val startZone = zone(entry.ownedStartZone, clock.zone)
    private val endZone = zone(entry.ownedEndZone, clock.zone)
    val range = "${clock.withZone(startZone).format(entry.ownedStart)} – ${clock.withZone(endZone).format(entry.ownedEnd)}"
    val offset = DayBoundary(startZone).dayOffset(entry.ownedStart, entry.ownedEnd, endZone)
}

@Composable
fun EntryRow(entry: Entry, boundary: DayBoundary, modifier: Modifier = Modifier, trailing: @Composable () -> Unit = {}) {
    val times = EntryTimeRange(entry, clockFormatter(boundary))
    Row(modifier.fillMaxWidth().padding(vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        BucketChip(entry.timeBucketCode ?: "—", entry.timeBucketColor, size = ChipSize.Compact)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(entry.timeBucketName ?: "No bucket", style = MaterialTheme.typography.bodyLarge)
            entry.description?.takeIf { it.isNotEmpty() }?.let {
                Text(
                    it,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            Text(
                DayOffsetMarker.appended(times.range, times.offset),
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.outline,
                modifier = Modifier.semantics { contentDescription = DayOffsetMarker.spoken(times.range, times.offset) },
            )
            if (entry.tags.isNotEmpty()) {
                FlowRow(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    entry.tags.forEach { TagChip(it.code, it.color) }
                }
            }
        }
        Text(
            DurationFormatter.compact(entry.ownedDuration),
            style = TimeHexType.duration,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        trailing()
    }
}

/** A ring that fills to `progress` (0–1), tinted by status like the web's goal cards. */
@Composable
fun ProgressRing(progress: Double, status: GoalStatusValue, colorHex: String?, modifier: Modifier = Modifier, strokeWidth: Dp = 8.dp) {
    val tint = when (status) {
        GoalStatusValue.Over -> TimeHexTheme.colors.over
        GoalStatusValue.Fail -> TimeHexTheme.colors.danger
        GoalStatusValue.Complete -> parsedColor(colorHex) ?: TimeHexTheme.colors.success
        GoalStatusValue.Incomplete -> parsedColor(colorHex) ?: TimeHexTheme.colors.primary
    }
    val fraction = if (status == GoalStatusValue.Over) 1f else progress.coerceIn(0.0, 1.0).toFloat()
    val track = MaterialTheme.colorScheme.outlineVariant
    Canvas(modifier) { drawRing(fraction, tint, track, strokeWidth.toPx()) }
}

private fun androidx.compose.ui.graphics.drawscope.DrawScope.drawRing(fraction: Float, tint: Color, track: Color, stroke: Float) {
    val inset = stroke / 2
    val arcSize = Size(size.width - stroke, size.height - stroke)
    drawArc(track, 0f, 360f, false, Offset(inset, inset), arcSize, style = Stroke(stroke))
    if (fraction > 0f) {
        drawArc(tint, -90f, 360f * fraction, false, Offset(inset, inset), arcSize, style = Stroke(stroke, cap = StrokeCap.Round))
    }
}

/** The day's overall completion, coloured with the web calendar's gradient. */
@Composable
fun DayCompletionRing(percentage: Double, size: Dp = 160.dp, caption: String? = null) {
    val text = CompletionGradient.text(percentage)
    val tint = Color(CompletionGradient.argb(percentage))
    val track = MaterialTheme.colorScheme.outlineVariant
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(8.dp),
        modifier = Modifier.clearAndSetSemantics { contentDescription = "Goal completion $text" },
    ) {
        Box(Modifier.size(size), contentAlignment = Alignment.Center) {
            Canvas(Modifier.size(size)) {
                drawRing((percentage / 100).coerceIn(0.0, 1.0).toFloat(), tint, track, 12.dp.toPx())
            }
            Text(text, fontSize = (size.value * 0.15f).sp, fontWeight = FontWeight.Bold, style = TimeHexType.duration, maxLines = 1)
        }
        caption?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant) }
    }
}

object GoalTarget {
    fun text(minimum: Double?, maximum: Double?): String? = when {
        minimum != null && maximum != null -> "${DurationFormatter.compact(minimum)} – ${DurationFormatter.compact(maximum)}"
        minimum != null -> "at least ${DurationFormatter.compact(minimum)}"
        maximum != null -> "at most ${DurationFormatter.compact(maximum)}"
        else -> null
    }
}

@Composable
fun GoalStatusCard(
    code: String,
    name: String,
    colorHex: String?,
    status: GoalStatusValue,
    formattedDuration: String,
    progress: Double?,
    minimum: Double?,
    maximum: Double?,
    asteriskReason: String?,
    modifier: Modifier = Modifier,
) {
    val statusColor = when (status) {
        GoalStatusValue.Complete -> TimeHexTheme.colors.success
        GoalStatusValue.Over -> TimeHexTheme.colors.over
        GoalStatusValue.Fail -> TimeHexTheme.colors.danger
        GoalStatusValue.Incomplete -> MaterialTheme.colorScheme.outline
    }
    val statusIcon = when (status) {
        GoalStatusValue.Complete -> Icons.Default.Check
        GoalStatusValue.Incomplete -> Icons.Default.Remove
        else -> Icons.Default.Close
    }
    val phrase = when (status) {
        GoalStatusValue.Complete -> "met"
        GoalStatusValue.Over -> "over the maximum"
        GoalStatusValue.Fail -> "missed"
        GoalStatusValue.Incomplete -> "in progress"
    }
    val target = GoalTarget.text(minimum, maximum)
    val label = listOfNotNull(name, formattedDuration, phrase, target, asteriskReason).joinToString(", ")
    Card(
        modifier = modifier.clearAndSetSemantics { contentDescription = label },
        border = BorderStroke(2.dp, bucketColor(colorHex).copy(alpha = 0.35f)),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainer),
    ) {
        Column(
            Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 12.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Box(Modifier.size(96.dp), contentAlignment = Alignment.Center) {
                ProgressRing(progress ?: 1.0, status, colorHex, Modifier.size(96.dp))
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(code, style = TimeHexType.code, color = bucketColor(colorHex), maxLines = 1)
                    Icon(statusIcon, contentDescription = null, tint = statusColor, modifier = Modifier.size(16.dp))
                }
            }
            Text(name, style = MaterialTheme.typography.titleSmall, textAlign = TextAlign.Center, maxLines = 2)
            Text(formattedDuration, style = TimeHexType.duration, color = MaterialTheme.colorScheme.onSurfaceVariant)
            target?.let {
                Text(it, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.outline, textAlign = TextAlign.Center)
            }
            asteriskReason?.let {
                Text(
                    "* $it",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.outline,
                    textAlign = TextAlign.Center,
                    maxLines = 2,
                )
            }
        }
    }
}

/** A titled group of rows, the Compose stand-in for an inset-grouped list section. */
@Composable
fun FormSection(
    title: String? = null,
    footer: (@Composable () -> Unit)? = null,
    trailingTitle: (@Composable () -> Unit)? = null,
    contained: Boolean = true,
    content: @Composable ColumnScope.() -> Unit,
) {
    Column(Modifier.fillMaxWidth().padding(vertical = 8.dp)) {
        if (title != null) {
            Row(Modifier.fillMaxWidth().padding(horizontal = 4.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(
                    title,
                    style = MaterialTheme.typography.titleSmall,
                    color = MaterialTheme.colorScheme.primary,
                    modifier = Modifier.weight(1f).semantics { heading() },
                )
                trailingTitle?.invoke()
            }
        }
        if (contained) {
            Surface(shape = RoundedCornerShape(16.dp), color = MaterialTheme.colorScheme.surfaceContainerLow, modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.padding(horizontal = 16.dp, vertical = 8.dp), content = content)
            }
        } else {
            Column(Modifier.fillMaxWidth().padding(vertical = 4.dp), content = content)
        }
        if (footer != null) {
            Box(Modifier.padding(horizontal = 4.dp, vertical = 6.dp)) {
                androidx.compose.runtime.CompositionLocalProvider(
                    androidx.compose.material3.LocalContentColor provides MaterialTheme.colorScheme.onSurfaceVariant,
                    androidx.compose.material3.LocalTextStyle provides MaterialTheme.typography.bodySmall,
                ) { footer() }
            }
        }
    }
}

@Composable
fun FooterText(text: String, isError: Boolean = false) {
    Text(
        text,
        style = MaterialTheme.typography.bodySmall,
        color = if (isError) TimeHexTheme.colors.danger else MaterialTheme.colorScheme.onSurfaceVariant,
    )
}

/** Centered placeholder for an empty list, like iOS's ContentUnavailableView. */
@Composable
fun EmptyState(title: String, description: String, modifier: Modifier = Modifier, action: (@Composable () -> Unit)? = null) {
    Column(
        modifier.fillMaxWidth().padding(vertical = 40.dp, horizontal = 24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(title, style = MaterialTheme.typography.titleMedium, textAlign = TextAlign.Center)
        Text(description, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
        if (action != null) {
            Spacer(Modifier.width(1.dp))
            action()
        }
    }
}

@Composable
fun ErrorDialog(title: String, message: String?, onDismiss: () -> Unit) {
    if (message == null) return
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(title) },
        text = { Text(message) },
        confirmButton = { TextButton(onClick = onDismiss) { Text("OK") } },
    )
}

/** A destructive confirmation; `onConfirm` runs after the dialog closes. */
@Composable
fun ConfirmDialog(
    title: String,
    message: String,
    confirmLabel: String,
    onConfirm: () -> Unit,
    onDismiss: () -> Unit,
    destructive: Boolean = true,
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(title) },
        text = { Text(message) },
        confirmButton = {
            TextButton(onClick = {
                onDismiss()
                onConfirm()
            }) {
                Text(confirmLabel, color = if (destructive) TimeHexTheme.colors.danger else MaterialTheme.colorScheme.primary)
            }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } },
    )
}
