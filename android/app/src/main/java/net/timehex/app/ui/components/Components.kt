package net.timehex.app.ui.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.WarningAmber
import androidx.compose.material.icons.filled.WifiOff
import androidx.compose.material3.AlertDialog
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
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import kotlinx.coroutines.delay
import net.timehex.app.api.ApiError
import net.timehex.app.format.ClockText
import net.timehex.app.format.DurationFormatter
import net.timehex.app.model.Entry
import net.timehex.app.time.DayBoundary
import net.timehex.app.ui.LocalIs24HourClock
import net.timehex.app.ui.theme.TimeHexTheme
import net.timehex.app.ui.theme.TimeHexType

/** Shown while the app knows it can't reach the server. */
@Composable
fun OfflineBanner(hasCachedData: Boolean, modifier: Modifier = Modifier) {
    Row(modifier.fillMaxWidth().padding(vertical = 4.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Icon(Icons.Default.WifiOff, contentDescription = null, tint = TimeHexTheme.colors.warning)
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
        Icon(Icons.Default.WarningAmber, contentDescription = null, tint = TimeHexTheme.colors.warning)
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
        color = TimeHexTheme.colors.highlighted,
        autoSize = TextAutoSize.StepBased(minFontSize = 24.sp, maxFontSize = TimeHexType.timer.fontSize),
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

/** A zone the server named, or null for one this phone doesn't know. */
internal fun zoneOrNull(name: String?): ZoneId? = name?.let { runCatching { ZoneId.of(it) }.getOrNull() }

/** Each end uses the account zone at that instant. Older servers omit the zones. */
internal class EntryTimeRange(entry: Entry, clock: DateTimeFormatter) {
    private val startZone = zoneOrNull(entry.ownedStartZone) ?: clock.zone
    private val endZone = zoneOrNull(entry.ownedEndZone) ?: clock.zone
    val range = "${clock.withZone(startZone).format(entry.ownedStart)} – ${clock.withZone(endZone).format(entry.ownedEnd)}"
    val offset = DayBoundary(startZone).dayOffset(entry.ownedStart, entry.ownedEnd, endZone)
}

@Composable
fun EntryRow(entry: Entry, boundary: DayBoundary, modifier: Modifier = Modifier, trailing: @Composable () -> Unit = {}) {
    val times = EntryTimeRange(entry, clockFormatter(boundary))
    val stacked = LocalDensity.current.fontScale >= STACKING_FONT_SCALE
    val colors = TimeHexTheme.colors
    Row(modifier.fillMaxWidth().padding(vertical = 12.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        if (!stacked) ChipColumn(entry.timeBucketCode ?: "—", entry.timeBucketColor)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            if (stacked) BucketChip(entry.timeBucketCode ?: "—", entry.timeBucketColor, size = ChipSize.Compact)
            Text(
                entry.timeBucketName ?: "No bucket",
                style = MaterialTheme.typography.bodyLarge,
                fontWeight = FontWeight.SemiBold,
                color = colors.highlighted,
            )
            entry.description?.takeIf { it.isNotEmpty() }?.let {
                Text(it, style = MaterialTheme.typography.bodySmall, color = colors.text, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
            Text(
                DayOffsetMarker.appended(times.range, times.offset),
                style = MaterialTheme.typography.labelSmall,
                color = colors.muted,
                modifier = Modifier.semantics { contentDescription = DayOffsetMarker.spoken(times.range, times.offset) },
            )
            if (stacked) EntryDuration(entry)
            if (entry.tags.isNotEmpty()) {
                FlowRow(
                    Modifier.padding(top = 4.dp),
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    entry.tags.forEach { TagChip(it.code, it.color) }
                }
            }
        }
        if (!stacked) EntryDuration(entry)
        trailing()
    }
}

@Composable
private fun EntryDuration(entry: Entry) {
    Text(DurationFormatter.compact(entry.ownedDuration), style = TimeHexType.duration, color = TimeHexTheme.colors.highlighted)
}

/** The one card style: a panel on the shell. */
@Composable
fun Panel(modifier: Modifier = Modifier, contentPadding: PaddingValues = PaddingValues(16.dp), content: @Composable ColumnScope.() -> Unit) {
    Surface(shape = MaterialTheme.shapes.medium, color = TimeHexTheme.colors.panel, modifier = modifier.fillMaxWidth()) {
        Column(Modifier.padding(contentPadding), content = content)
    }
}

/** A section's heading above its panel, with what it adds up to at the end. */
@Composable
fun SectionHeading(title: String, trailing: (@Composable () -> Unit)? = null) {
    Row(Modifier.fillMaxWidth().padding(start = 4.dp, end = 4.dp, top = 8.dp, bottom = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(
            title,
            style = MaterialTheme.typography.titleMedium,
            color = TimeHexTheme.colors.highlighted,
            modifier = Modifier.weight(1f).semantics { heading() },
        )
        trailing?.invoke()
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
        if (title != null) SectionHeading(title, trailingTitle)
        if (contained) {
            Panel(contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp), content = content)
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
        color = if (isError) TimeHexTheme.colors.error else MaterialTheme.colorScheme.onSurfaceVariant,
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
                Text(confirmLabel, color = if (destructive) TimeHexTheme.colors.error else MaterialTheme.colorScheme.primary)
            }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } },
    )
}
