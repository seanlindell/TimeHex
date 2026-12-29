package net.timehex.app.ui.track

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.CompareArrows
import androidx.compose.material.icons.filled.ContentCut
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.Stop
import androidx.compose.material.icons.outlined.Sell
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import net.timehex.app.model.Bucket
import net.timehex.app.model.CurrentFlow
import net.timehex.app.model.Tag
import net.timehex.app.time.DayBoundary
import net.timehex.app.ui.components.BucketChip
import net.timehex.app.ui.components.ChipSize
import net.timehex.app.ui.components.ElapsedTimerText
import net.timehex.app.ui.components.TagChip
import net.timehex.app.ui.components.clockFormatter
import net.timehex.app.ui.theme.TimeHexTheme
import net.timehex.app.ui.theme.bucketColor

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
    val running = flow.isRunning && start != null
    Card(
        modifier = Modifier.fillMaxWidth(),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainer),
        border = if (running) {
            BorderStroke(2.dp, bucketColor(flow.timeBucketColor))
        } else {
            BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
        },
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            if (flow.isRunning && start != null) {
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                    BucketChip(flow.timeBucketCode ?: "—", flow.timeBucketColor)
                    Column(Modifier.weight(1f)) {
                        Text(flow.timeBucketName ?: "No bucket", style = MaterialTheme.typography.titleMedium)
                        flow.description?.takeIf { it.isNotEmpty() }?.let {
                            Text(
                                it,
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                }
                ElapsedTimerText(start)
                Text(
                    "Started ${clockFormatter(boundary).format(start)}",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.outline,
                )
                TagRow(tags, canEdit, onEditTags)
                RunningControls(canEdit, onStop, onSwitch, onAdjust, onSplit, onEditTags)
            } else {
                Text("Nothing running", style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Button(onClick = onStart, enabled = canEdit, modifier = Modifier.fillMaxWidth()) { Text("Start Tracking") }
                if (quickStartBuckets.isNotEmpty()) {
                    Text("Recent", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.outline)
                    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        quickStartBuckets.forEach { bucket ->
                            Box(
                                Modifier
                                    .clickable(enabled = canEdit, role = Role.Button) { onQuickStart(bucket.id) }
                                    .semantics { contentDescription = "Start ${bucket.name}" },
                            ) { BucketChip(bucket.code, bucket.color, size = ChipSize.Compact) }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun TagRow(tags: List<Tag>, canEdit: Boolean, onEditTags: () -> Unit) {
    Row(
        Modifier
            .clickable(enabled = canEdit, role = Role.Button, onClick = onEditTags)
            .semantics { contentDescription = if (tags.isEmpty()) "Add Tags" else "Edit Tags" }
            .padding(vertical = 4.dp),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Icons.Outlined.Sell, contentDescription = null, modifier = Modifier.size(16.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
        if (tags.isEmpty()) {
            Text("Add Tags", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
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
private fun RunningControls(
    canEdit: Boolean,
    onStop: () -> Unit,
    onSwitch: () -> Unit,
    onAdjust: () -> Unit,
    onSplit: () -> Unit,
    onEditTags: () -> Unit,
) {
    var menu by remember { mutableStateOf(false) }
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
        Button(
            onClick = onStop,
            enabled = canEdit,
            // Without its own content colour the button takes the theme's onPrimary: green on red in dark mode.
            colors = ButtonDefaults.buttonColors(containerColor = TimeHexTheme.colors.danger, contentColor = TimeHexTheme.colors.onDanger),
            contentPadding = CompactButtonPadding,
            modifier = Modifier.weight(1f),
        ) {
            IconLabel(Icons.Default.Stop, "Stop")
        }
        OutlinedButton(onClick = onSwitch, enabled = canEdit, contentPadding = CompactButtonPadding, modifier = Modifier.weight(1f)) {
            IconLabel(Icons.AutoMirrored.Filled.CompareArrows, "Switch")
        }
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
}
