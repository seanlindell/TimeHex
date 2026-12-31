package net.timehex.app.ui.components

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.size
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import net.timehex.app.ui.theme.TimeHexTheme

/** Outlined hexagonal clock mark in the theme's primary colour (no filled tile). */
@Composable
fun TimeHexClockMark(modifier: Modifier = Modifier, width: Dp = 34.dp) {
    val color = TimeHexTheme.colors.primary
    Canvas(modifier.size(width, width * 1.06f)) {
        val stroke = Stroke(
            width = (width * 0.11f).toPx().coerceAtLeast(2.dp.toPx()),
            cap = StrokeCap.Round,
            join = StrokeJoin.Round,
        )
        drawPath(hexagonPath(size), color, style = stroke)
        val hands = Path().apply {
            moveTo(size.width * 0.50f, size.height * 29.4f / 106f)
            lineTo(size.width * 0.50f, size.height * 54.5f / 106f)
            lineTo(size.width * 68.6f / 100f, size.height * 65.6f / 106f)
        }
        drawPath(hands, color, style = stroke)
    }
}

/** The outlined clock mark beside "TimeHex" in one colour, for signed-out screens. */
@Composable
fun BrandLockup(modifier: Modifier = Modifier) {
    val scale = LocalDensity.current.fontScale.coerceIn(1f, 1.4f)
    Row(
        modifier = modifier.clearAndSetSemantics {
            contentDescription = "TimeHex"
            heading()
        },
        horizontalArrangement = Arrangement.spacedBy(10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        TimeHexClockMark(width = 34.dp * scale)
        Text(
            "TimeHex",
            style = MaterialTheme.typography.displaySmall,
            color = TimeHexTheme.colors.highlighted,
        )
    }
}
