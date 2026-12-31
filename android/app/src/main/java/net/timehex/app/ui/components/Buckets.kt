package net.timehex.app.ui.components

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Star
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlin.math.roundToInt
import net.timehex.app.api.goal
import net.timehex.app.format.DurationFormatter
import net.timehex.app.model.BucketSlice
import net.timehex.app.ui.theme.TimeHexTheme
import net.timehex.app.ui.theme.TimeHexType
import net.timehex.app.ui.theme.bucketColor
import net.timehex.app.ui.theme.edgeColor
import net.timehex.app.ui.theme.inkColor
import net.timehex.app.ui.theme.tintColor

/** The outlined, tinted block of a colour a person picked. */
@Composable
fun Modifier.bucketBlock(colorHex: String?, radius: Dp, outline: Dp): Modifier {
    val shape = RoundedCornerShape(radius)
    return background(TimeHexTheme.colors.panel, shape)
        .background(tintColor(colorHex), shape)
        .border(outline, edgeColor(colorHex), shape)
}

enum class ChipSize { Regular, Compact }

internal val ChipSidePadding = 13.dp

/**
 * A bucket's or a goal's short code: its colour as an outline, faintly as the
 * background, and as readable text. The web draws the same block everywhere a
 * bucket appears, so a bucket looks like the same thing in every client.
 */
@Composable
fun BucketChip(code: String, colorHex: String?, modifier: Modifier = Modifier, size: ChipSize = ChipSize.Regular) {
    val regular = size == ChipSize.Regular
    Text(
        code,
        style = if (regular) TimeHexType.code else TimeHexType.codeCompact,
        color = inkColor(colorHex),
        maxLines = 1,
        softWrap = false,
        textAlign = TextAlign.Center,
        modifier = modifier
            .bucketBlock(colorHex, if (regular) 12.dp else 8.dp, if (regular) 3.dp else 2.dp)
            .padding(if (regular) PaddingValues(horizontal = ChipSidePadding, vertical = 8.dp) else PaddingValues(horizontal = 7.dp, vertical = 4.dp)),
    )
}

/** The chip at the start of a list's row, as wide in every row, so the names line up. */
@Composable
fun ChipColumn(code: String, colorHex: String?, modifier: Modifier = Modifier) {
    BucketChip(code, colorHex, modifier.width(58.dp * LocalDensity.current.fontScale), ChipSize.Compact)
}

/** A tag, styled to read as secondary to a [BucketChip]. */
@Composable
fun TagChip(code: String, colorHex: String?, modifier: Modifier = Modifier) {
    Text(
        code,
        style = TimeHexType.tag,
        color = inkColor(colorHex),
        maxLines = 1,
        softWrap = false,
        modifier = modifier
            .background(tintColor(colorHex), CircleShape)
            .border(1.dp, edgeColor(colorHex).copy(alpha = 0.55f), CircleShape)
            .padding(horizontal = 8.dp, vertical = 2.dp),
    )
}

/** A colour as it is; the hairline keeps white visible on a panel. */
@Composable
fun ColorDot(colorHex: String?, modifier: Modifier = Modifier, size: Dp = 10.dp) {
    Box(
        modifier.size(size)
            .background(bucketColor(colorHex), CircleShape)
            .border(1.dp, TimeHexTheme.colors.muted.copy(alpha = 0.4f), CircleShape),
    )
}

/**
 * A bucket, tag or goal as the web's lists draw it: a block in its own colour,
 * code first, name under it.
 */
@Composable
fun BucketTile(
    code: String,
    name: String,
    colorHex: String?,
    modifier: Modifier = Modifier,
    detail: String? = null,
    isSelected: Boolean = false,
    isFavorite: Boolean = false,
) {
    Column(
        modifier
            .fillMaxWidth()
            .heightIn(min = 92.dp)
            .bucketBlock(colorHex, 18.dp, 3.5.dp)
            .padding(14.dp),
        verticalArrangement = Arrangement.SpaceBetween,
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(code, style = TimeHexType.tile, color = inkColor(colorHex), maxLines = 1, softWrap = false)
            if (isFavorite) Icon(Icons.Default.Star, contentDescription = "Favorite", tint = inkColor(colorHex), modifier = Modifier.size(18.dp))
            if (isSelected) {
                Spacer(Modifier.weight(1f))
                Icon(Icons.Default.CheckCircle, contentDescription = null, tint = inkColor(colorHex), modifier = Modifier.size(20.dp))
            }
        }
        Column(Modifier.padding(top = 10.dp)) {
            Text(
                name,
                style = MaterialTheme.typography.labelMedium,
                color = TimeHexTheme.colors.highlighted,
                maxLines = 3,
                overflow = TextOverflow.Ellipsis,
            )
            detail?.let { Text(it, style = MaterialTheme.typography.labelSmall, color = TimeHexTheme.colors.text) }
        }
    }
}

/** Tiles side by side, as many as fit, each row as tall as its longest name needs. */
@Composable
fun <T> TileGrid(items: List<T>, modifier: Modifier = Modifier, tile: @Composable (T, Modifier) -> Unit) {
    BoxWithConstraints(modifier.fillMaxWidth()) {
        val gap = 12.dp
        val narrowest = 140.dp * LocalDensity.current.fontScale.coerceIn(1f, STACKING_FONT_SCALE)
        val columns = ((maxWidth + gap) / (narrowest + gap)).toInt().coerceAtLeast(1)
        Column(verticalArrangement = Arrangement.spacedBy(gap)) {
            items.chunked(columns).forEach { row ->
                Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(gap)) {
                    row.forEach { item -> Box(Modifier.weight(1f)) { tile(item, Modifier.fillMaxHeight()) } }
                    repeat(columns - row.size) { Spacer(Modifier.weight(1f)) }
                }
            }
        }
    }
}

/**
 * A bar in a colour a person picked, filled to `fraction` (0–1) of its width.
 * The hairline keeps white visible on a light track and black on a dark one.
 */
@Composable
fun UserColorBar(colorHex: String?, fraction: Double, modifier: Modifier = Modifier, marks: List<Double> = emptyList()) {
    val colors = TimeHexTheme.colors
    val fill = bucketColor(colorHex)
    Canvas(modifier.fillMaxWidth().height(16.dp)) {
        val height = 8.dp.toPx()
        val top = (size.height - height) / 2
        val round = CornerRadius(height / 2)
        drawRoundRect(colors.inset, Offset(0f, top), Size(size.width, height), round)
        if (fraction > 0) {
            val width = (size.width * fraction.coerceAtMost(1.0).toFloat()).coerceAtLeast(height)
            drawRoundRect(fill, Offset(0f, top), Size(width, height), round)
            val hairline = 1.dp.toPx()
            drawRoundRect(
                colors.muted.copy(alpha = 0.4f), Offset(hairline / 2, top + hairline / 2),
                Size(width - hairline, height - hairline), round, Stroke(hairline),
            )
        }
        val markWidth = 2.dp.toPx()
        marks.forEach { mark ->
            drawRoundRect(colors.highlighted, Offset(size.width * mark.toFloat() - markWidth / 2, 0f), Size(markWidth, size.height), CornerRadius(markWidth / 2))
        }
    }
}

/** How a day's tracked time split across buckets: one bar each, against the largest. */
@Composable
fun BucketBars(slices: List<BucketSlice>, total: Double) {
    val largest = slices.maxOfOrNull { it.duration }?.takeIf { it > 0 } ?: 1.0
    val stacked = LocalDensity.current.fontScale >= STACKING_FONT_SCALE
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        slices.forEach { slice ->
            val share = if (total > 0) "${(slice.duration / total * 100).roundToInt()}%" else "0%"
            Row(
                Modifier.fillMaxWidth().clearAndSetSemantics {
                    contentDescription = "${slice.name}, ${DurationFormatter.compact(slice.duration)}, $share"
                },
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (!stacked) ChipColumn(slice.code, slice.color)
                Column(Modifier.weight(1f)) {
                    Text(
                        slice.name,
                        style = MaterialTheme.typography.labelLarge,
                        color = TimeHexTheme.colors.highlighted,
                        maxLines = if (stacked) 3 else 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                    UserColorBar(slice.color, slice.duration / largest)
                }
                // As wide in every row, so the bars are drawn against the same length.
                Column(Modifier.widthIn(min = 62.dp * LocalDensity.current.fontScale), horizontalAlignment = Alignment.End) {
                    Text(DurationFormatter.compact(slice.duration), style = TimeHexType.duration, color = TimeHexTheme.colors.highlighted)
                    Text(share, style = MaterialTheme.typography.labelSmall, color = TimeHexTheme.colors.muted)
                }
            }
        }
    }
}
