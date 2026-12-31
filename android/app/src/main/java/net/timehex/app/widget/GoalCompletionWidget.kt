package net.timehex.app.widget

import android.content.Context
import android.content.res.Configuration
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.GlanceTheme
import androidx.glance.Image
import androidx.glance.ImageProvider
import androidx.glance.LocalContext
import androidx.glance.LocalSize
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.SizeMode
import androidx.glance.appwidget.provideContent
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.height
import androidx.glance.layout.size
import androidx.glance.layout.width
import androidx.glance.semantics.contentDescription
import androidx.glance.semantics.semantics
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import net.timehex.app.model.Goal
import net.timehex.app.sync.TrackingSnapshot

/** Today's goal completion at a glance: the number the web dashboard leads with. */
class GoalCompletionWidget : GlanceAppWidget() {
    override val sizeMode = SizeMode.Responsive(setOf(SMALL, MEDIUM))

    override suspend fun provideGlance(context: Context, id: GlanceId) {
        Widgets.prime(context)
        provideContent {
            val state by Widgets.state.collectAsState()
            GlanceTheme {
                WidgetContainer {
                    val current = state ?: return@WidgetContainer
                    when {
                        current.isSignedOut -> SignedOutContent()
                        LocalSize.current.width >= MEDIUM.width -> Medium(current)
                        else -> Small(current)
                    }
                }
            }
        }
    }

    override suspend fun providePreview(context: Context, widgetCategory: Int) {
        val sample = WidgetPreviews.state()
        provideContent {
            GlanceTheme {
                WidgetContainer {
                    if (LocalSize.current.width >= MEDIUM.width) Medium(sample) else Small(sample)
                }
            }
        }
    }

    @Composable
    private fun Score(state: WidgetState, size: Int) {
        val context = LocalContext.current
        val night = (context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
        val percentage = state.snapshot.displayPercentage
        Box(
            modifier = GlanceModifier.size(size.dp).semantics {
                contentDescription = "Goal completion, " + (percentage?.let { "${percentText(it)}" } ?: "unavailable")
            },
            contentAlignment = Alignment.Center,
        ) {
            Image(ImageProvider(scoreBitmap(percentage, night)), contentDescription = null, modifier = GlanceModifier.fillMaxSize())
            Text(
                percentText(percentage),
                style = TextStyle(color = WidgetColors.label, fontSize = (size / 4.5).sp, fontWeight = FontWeight.Bold),
                maxLines = 1,
            )
        }
    }

    @Composable
    private fun Small(state: WidgetState) {
        val goals = state.snapshot.goals
        Column(
            modifier = GlanceModifier.fillMaxSize(),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Score(state, 76)
            Spacer(GlanceModifier.height(6.dp))
            if (state.isFromCache(TrackingSnapshot.Part.Goals)) {
                StaleBadge(state.snapshot.cacheDate(TrackingSnapshot.Part.Goals))
            } else {
                val met = goals.count { it.status.isMet }
                Text(
                    if (goals.isEmpty()) "No goals today" else "$met of ${goals.size} goals met",
                    style = TextStyle(color = WidgetColors.secondary, fontSize = 11.sp),
                    maxLines = 1,
                )
            }
        }
    }

    @Composable
    private fun Medium(state: WidgetState) {
        val goals = state.snapshot.goals
        Row(modifier = GlanceModifier.fillMaxSize(), verticalAlignment = Alignment.CenterVertically) {
            Score(state, 80)
            Spacer(GlanceModifier.width(14.dp))
            Column(modifier = GlanceModifier.defaultWeight()) {
                if (goals.isEmpty()) {
                    Text("No goals are active today.", style = TextStyle(color = WidgetColors.secondary, fontSize = 12.sp))
                } else {
                    goals.take(3).forEach {
                        GoalRow(it)
                        Spacer(GlanceModifier.height(5.dp))
                    }
                    if (goals.size > 3) {
                        Text("+${goals.size - 3} more", style = TextStyle(color = WidgetColors.secondary, fontSize = 10.sp))
                    }
                }
                if (state.isFromCache(TrackingSnapshot.Part.Goals)) {
                    StaleBadge(state.snapshot.cacheDate(TrackingSnapshot.Part.Goals))
                }
            }
        }
    }

    companion object {
        val SMALL = DpSize(110.dp, 110.dp)
        val MEDIUM = DpSize(250.dp, 110.dp)
    }
}
