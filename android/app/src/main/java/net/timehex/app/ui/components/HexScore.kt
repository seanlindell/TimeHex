package net.timehex.app.ui.components

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathMeasure
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlin.math.floor
import net.timehex.app.format.CompletionGradient
import net.timehex.app.format.DurationFormatter
import net.timehex.app.model.Goal
import net.timehex.app.ui.theme.TimeHexTheme

/** The brand's hexagon, from its top corner clockwise, on the web's 100 by 106 canvas. */
private val corners = listOf(50f to 6f, 91f to 29.5f, 91f to 76.5f, 50f to 100f, 9f to 76.5f, 9f to 29.5f)

fun hexagonPath(size: Size) = Path().apply {
    corners.forEachIndexed { index, (x, y) ->
        val left = x / 100 * size.width
        val top = y / 106 * size.height
        if (index == 0) moveTo(left, top) else lineTo(left, top)
    }
    close()
}

/** Whole percent, rounded down as on the web, so 99.9 doesn't read as a perfect day. */
fun scoreText(percentage: Double) = "${floor(percentage).toInt()}%"

/**
 * A day's score: the hexagon's outline fills clockwise, in the score's colour.
 *
 * The same shape at every size, large on a day and small for each day of a
 * month. The number is ordinary text inside it, so the colour never stands
 * alone and never has to pass as text. A day of overshot maximums scores below
 * zero: the outline stays empty and the number keeps the true value.
 */
@Composable
fun HexScore(percentage: Double?, width: Dp, stroke: Dp, modifier: Modifier = Modifier, label: @Composable BoxScope.() -> Unit) {
    val filled by animateFloatAsState(((percentage ?: 0.0) / 100).coerceIn(0.0, 1.0).toFloat(), tween(600), label = "score")
    val track = TimeHexTheme.colors.inset
    val outline = remember { Path() }
    Box(modifier.size(width, width * 1.06f), contentAlignment = Alignment.Center) {
        Canvas(Modifier.matchParentSize()) {
            val hexagon = hexagonPath(size)
            drawPath(hexagon, track, style = Stroke(stroke.toPx(), join = StrokeJoin.Round))
            if (filled > 0f && percentage != null) {
                val measure = PathMeasure().apply { setPath(hexagon, false) }
                outline.reset()
                measure.getSegment(0f, measure.length * filled, outline, true)
                drawPath(
                    outline,
                    Color(CompletionGradient.argb(percentage)),
                    style = Stroke(stroke.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round),
                )
            }
        }
        label()
    }
}

/** The brand's hexagon over a screen's name: how the signed-out screens open. */
@Composable
fun BrandHeader(title: String, subtitle: String, modifier: Modifier = Modifier) {
    val color = TimeHexTheme.colors.primary
    Column(modifier, horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Canvas(Modifier.padding(bottom = 8.dp).size(64.dp, 68.dp)) {
            drawPath(hexagonPath(size), color, style = Stroke(8.dp.toPx(), join = StrokeJoin.Round))
        }
        Text(
            title,
            style = MaterialTheme.typography.displaySmall,
            color = TimeHexTheme.colors.highlighted,
            textAlign = TextAlign.Center,
            modifier = Modifier.semantics { heading() },
        )
        Text(subtitle, style = MaterialTheme.typography.bodyMedium, color = TimeHexTheme.colors.muted, textAlign = TextAlign.Center)
    }
}

/** The day's score with what goes into it beside it, as on the web's day page. */
@Composable
fun ScoreSummary(percentage: Double, metCount: Int, goalCount: Int, modifier: Modifier = Modifier, tracked: Double? = null) {
    val scale = LocalDensity.current.fontScale
    val width = 112.dp * scale.coerceIn(1f, 1.5f)
    val spoken = "Goal completion ${CompletionGradient.text(percentage)}, $metCount of $goalCount goals met" +
        tracked?.let { ", ${DurationFormatter.compact(it)} tracked" }.orEmpty()
    val number: @Composable () -> Unit = {
        HexScore(percentage, width, width * 0.08f) {
            Text(
                scoreText(percentage),
                // Sized to the hexagon, which already grows with the text size.
                fontSize = (width.value * 0.235f / scale).sp,
                fontWeight = FontWeight.ExtraBold,
                letterSpacing = (-1).sp,
                color = TimeHexTheme.colors.highlighted,
                maxLines = 1,
            )
        }
    }
    val words: @Composable () -> Unit = {
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text("Goal progress", style = MaterialTheme.typography.titleMedium, color = TimeHexTheme.colors.highlighted)
            Text("$metCount of $goalCount goals met", style = MaterialTheme.typography.bodyMedium, color = TimeHexTheme.colors.muted)
            tracked?.let {
                Text(
                    buildAnnotatedString {
                        withStyle(SpanStyle(TimeHexTheme.colors.highlighted, fontWeight = FontWeight.Bold)) { append(DurationFormatter.compact(it)) }
                        append(" tracked")
                    },
                    style = MaterialTheme.typography.bodyMedium,
                    color = TimeHexTheme.colors.muted,
                )
            }
        }
    }
    val described = modifier.fillMaxWidth().clearAndSetSemantics { contentDescription = spoken }
    if (scale >= STACKING_FONT_SCALE) {
        Column(described, verticalArrangement = Arrangement.spacedBy(12.dp)) {
            number()
            words()
        }
    } else {
        Row(described, horizontalArrangement = Arrangement.spacedBy(20.dp), verticalAlignment = Alignment.CenterVertically) {
            number()
            words()
        }
    }
}

/** From this text size on, a row's parts go under each other instead of beside each other. */
const val STACKING_FONT_SCALE = 1.5f
