package net.timehex.app.ui.track

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.CompareArrows
import androidx.compose.material.icons.filled.ContentCut
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Stop
import androidx.compose.material.icons.outlined.Sell
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import java.time.Instant
import net.timehex.app.model.Bucket
import net.timehex.app.model.CurrentFlow
import net.timehex.app.model.Tag
import net.timehex.app.time.DayBoundary
import net.timehex.app.ui.components.BucketChip
import net.timehex.app.ui.components.ChipSidePadding
import net.timehex.app.ui.components.ElapsedTimerText
import net.timehex.app.ui.components.Panel
import net.timehex.app.ui.components.STACKING_FONT_SCALE
import net.timehex.app.ui.components.TagChip
import net.timehex.app.ui.components.bucketBlock
import net.timehex.app.ui.components.clockFormatter
import net.timehex.app.ui.theme.TimeHexTheme
import net.timehex.app.ui.theme.TimeHexType
import net.timehex.app.ui.theme.inkColor

/** The running flow, or the way to start one. */
@Composable
fun CurrentFlowCard(
    flow: CurrentFlow,
    tags: List<Tag>,
    boundary: DayBoundary,
    quickStartBuckets: List<Bucket>,
    canEdit: Boolean,
    onStart: () -> Unit,
    onQuickStart: (Int) -> Unit,
    onSwitch: () -> Unit,
    onAdjust: () -> Unit,
    onSplit: () -> Unit,
    onStop: () -> Unit,
    onEditTags: () -> Unit,
) {
    val start = flow.startInstant
    if (flow.isRunning && start != null) {
        // The bucket at its largest: the same block as its chip and its tile.
        BoxWithConstraints(Modifier.fillMaxWidth().bucketBlock(flow.timeBucketColor, 24.dp, 4.dp).padding(20.dp)) {
            // Room for the time beside the bucket. On a phone on its side, that is
            // also what keeps Stop above the navigation bar.
            val wide = maxWidth / LocalDensity.current.fontScale >= 480.dp
            Column(verticalArrangement = Arrangement.spacedBy(if (wide) 12.dp else 16.dp)) {
                if (wide) {
                    Row(horizontalArrangement = Arrangement.spacedBy(24.dp)) {
                        Column(Modifier.weight(1f)) {
                            RunningBucket(flow)
                            TagRow(tags, canEdit, onEditTags)
                        }
                        Elapsed(start, boundary, Alignment.End)
                    }
                } else {
                    RunningBucket(flow)
                    Elapsed(start, boundary, Alignment.Start)
                    TagRow(tags, canEdit, onEditTags)
                }
                RunningControls(canEdit, onStop, onSwitch, onAdjust, onSplit, onEditTags)
            }
        }
    } else {
        Panel(contentPadding = PaddingValues(20.dp)) {
            Text("Nothing running", style = MaterialTheme.typography.titleLarge, color = TimeHexTheme.colors.highlighted)
            Button(
                onClick = onStart,
                enabled = canEdit,
                shape = MaterialTheme.shapes.small,
                modifier = Modifier.fillMaxWidth().padding(top = 16.dp).heightIn(min = 52.dp),
            ) {
                Icon(Icons.Default.PlayArrow, contentDescription = null, modifier = Modifier.padding(end = 6.dp).size(20.dp))
                Text("Start Tracking")
            }
            if (quickStartBuckets.isNotEmpty()) QuickStart(quickStartBuckets, canEdit, onQuickStart)
        }
    }
}

@Composable
private fun RunningBucket(flow: CurrentFlow) = Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
    Text(flow.timeBucketCode ?: "—", style = TimeHexType.hero, color = inkColor(flow.timeBucketColor), maxLines = 1, softWrap = false)
    Text(flow.timeBucketName ?: "No bucket", style = MaterialTheme.typography.titleMedium, color = TimeHexTheme.colors.highlighted)
    flow.description?.takeIf { it.isNotEmpty() }?.let {
        Text(it, style = MaterialTheme.typography.bodyMedium, color = TimeHexTheme.colors.text, maxLines = 2, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
private fun Elapsed(start: Instant, boundary: DayBoundary, alignment: Alignment.Horizontal) = Column(horizontalAlignment = alignment) {
    ElapsedTimerText(start)
    Text(
        "Started ${clockFormatter(boundary).format(start)}",
        style = MaterialTheme.typography.bodySmall,
        color = TimeHexTheme.colors.text,
    )
}

/** The buckets used last, one tap from starting; the chips share the card's width, in fewer columns where four would cut a code off. */
@Composable
private fun QuickStart(buckets: List<Bucket>, canEdit: Boolean, onStart: (Int) -> Unit) {
    val measurer = rememberTextMeasurer()
    val widest = with(LocalDensity.current) { buckets.maxOf { measurer.measure(it.code, TimeHexType.code).size.width }.toDp() } + ChipSidePadding * 2
    Text(
        "Recent",
        style = MaterialTheme.typography.labelMedium,
        color = TimeHexTheme.colors.muted,
        modifier = Modifier.padding(top = 20.dp, bottom = 8.dp),
    )
    BoxWithConstraints {
        val columns = listOf(4, 2).firstOrNull { widest * it + 8.dp * (it - 1) <= maxWidth } ?: 1
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            buckets.chunked(columns).forEach { row ->
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    row.forEach { bucket ->
                        Box(
                            Modifier
                                .weight(1f)
                                .heightIn(min = 48.dp)
                                .clip(RoundedCornerShape(12.dp))
                                .clickable(enabled = canEdit, role = Role.Button) { onStart(bucket.id) }
                                .semantics { contentDescription = "Start ${bucket.name}" },
                            contentAlignment = Alignment.Center,
                        ) { BucketChip(bucket.code, bucket.color, Modifier.fillMaxWidth()) }
                    }
                }
            }
        }
    }
}

// `text` and not `muted` on the bucket's tint: a white bucket's tint in dark mode leaves `muted` too faint to read.
@Composable
private fun TagRow(tags: List<Tag>, canEdit: Boolean, onEditTags: () -> Unit) {
    Row(
        Modifier
            .heightIn(min = 48.dp)
            .clip(RoundedCornerShape(12.dp))
            .clickable(enabled = canEdit, role = Role.Button, onClick = onEditTags)
            .semantics { contentDescription = if (tags.isEmpty()) "Add Tags" else "Edit Tags" }
            .padding(vertical = 4.dp),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Icons.Outlined.Sell, contentDescription = null, modifier = Modifier.size(16.dp), tint = TimeHexTheme.colors.text)
        if (tags.isEmpty()) {
            Text("Add Tags", style = MaterialTheme.typography.labelLarge, color = TimeHexTheme.colors.text)
        } else {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                tags.forEach { TagChip(it.code, it.color) }
            }
        }
    }
}

/** Material's 24dp sides leave two buttons and a menu too little room on a narrow phone; iOS's bordered buttons use about this. */
private val CompactButtonPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp)

/**
 * An icon and a one-line label that gives up the icon, never the word, when
 * both don't fit: a narrow phone or a large font size otherwise broke "Switch"
 * across two lines.
 */
@Composable
private fun IconLabel(icon: ImageVector, text: String) {
    Layout(
        content = {
            Icon(icon, contentDescription = null, modifier = Modifier.size(18.dp))
            Text(text, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
        },
    ) { measurables, constraints ->
        val (iconMeasurable, textMeasurable) = measurables
        val gap = 6.dp.roundToPx()
        val loose = constraints.copy(minWidth = 0, minHeight = 0)
        val iconSlot = iconMeasurable.maxIntrinsicWidth(constraints.maxHeight) + gap
        val showIcon = iconSlot + textMeasurable.maxIntrinsicWidth(constraints.maxHeight) <= constraints.maxWidth
        val iconPlaceable = if (showIcon) iconMeasurable.measure(loose) else null
        val textPlaceable = textMeasurable.measure(
            loose.copy(maxWidth = if (showIcon) constraints.maxWidth - iconSlot else constraints.maxWidth),
        )
        val textX = iconPlaceable?.let { it.width + gap } ?: 0
        val contentWidth = textX + textPlaceable.width
        val width = contentWidth.coerceIn(constraints.minWidth, constraints.maxWidth)
        val height = maxOf(iconPlaceable?.height ?: 0, textPlaceable.height).coerceIn(constraints.minHeight, constraints.maxHeight)
        val startX = (width - contentWidth) / 2
        layout(width, height) {
            iconPlaceable?.placeRelative(startX, (height - iconPlaceable.height) / 2)
            textPlaceable.placeRelative(startX + textX, (height - textPlaceable.height) / 2)
        }
    }
}

@Composable
private fun StopButton(enabled: Boolean, onClick: () -> Unit, modifier: Modifier) {
    Button(
        onClick = onClick,
        enabled = enabled,
        // Without its own content colour the button takes the theme's onPrimary: green on red in dark mode.
        colors = ButtonDefaults.buttonColors(containerColor = TimeHexTheme.colors.error, contentColor = TimeHexTheme.colors.onError),
        contentPadding = CompactButtonPadding,
        shape = MaterialTheme.shapes.small,
        modifier = modifier.heightIn(min = 48.dp),
    ) { IconLabel(Icons.Default.Stop, "Stop") }
}

@Composable
private fun SwitchButton(enabled: Boolean, onClick: () -> Unit, modifier: Modifier) {
    Button(
        onClick = onClick,
        enabled = enabled,
        colors = ButtonDefaults.buttonColors(containerColor = TimeHexTheme.colors.panel, contentColor = TimeHexTheme.colors.highlighted),
        border = BorderStroke(1.dp, TimeHexTheme.colors.border),
        contentPadding = CompactButtonPadding,
        shape = MaterialTheme.shapes.small,
        modifier = modifier.heightIn(min = 48.dp),
    ) { IconLabel(Icons.AutoMirrored.Filled.CompareArrows, "Switch") }
}

/** Side by side, or under each other where the text is too large for that. */
@Composable
private fun RunningControls(
    canEdit: Boolean,
    onStop: () -> Unit,
    onSwitch: () -> Unit,
    onAdjust: () -> Unit,
    onSplit: () -> Unit,
    onEditTags: () -> Unit,
) = BoxWithConstraints {
    // Half of what the menu and the gaps leave, against "Switch" with its icon and padding.
    val stacked = (maxWidth - 72.dp) / 2 < 48.dp + 46.dp * LocalDensity.current.fontScale
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        if (stacked) StopButton(canEdit, onStop, Modifier.fillMaxWidth())
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
            if (!stacked) StopButton(canEdit, onStop, Modifier.weight(1f))
            SwitchButton(canEdit, onSwitch, Modifier.weight(1f))
            MoreMenu(canEdit, onAdjust, onSplit, onEditTags)
        }
    }
}

@Composable
private fun MoreMenu(canEdit: Boolean, onAdjust: () -> Unit, onSplit: () -> Unit, onEditTags: () -> Unit) {
    var menu by remember { mutableStateOf(false) }
    Box {
        IconButton(onClick = { menu = true }, enabled = canEdit) {
            Icon(Icons.Default.MoreVert, contentDescription = "More timer actions")
        }
        DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
            DropdownMenuItem(
                text = { Text("Adjust Timer…") },
                leadingIcon = { Icon(Icons.Default.Edit, null) },
                onClick = {
                    menu = false
                    onAdjust()
                },
            )
            DropdownMenuItem(
                text = { Text("Split Timer…") },
                leadingIcon = { Icon(Icons.Default.ContentCut, null) },
                onClick = {
                    menu = false
                    onSplit()
                },
            )
            DropdownMenuItem(
                text = { Text("Edit Tags…") },
                leadingIcon = { Icon(Icons.Outlined.Sell, null) },
                onClick = {
                    menu = false
                    onEditTags()
                },
            )
        }
    }
}
