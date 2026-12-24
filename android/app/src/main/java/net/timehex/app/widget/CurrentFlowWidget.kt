package net.timehex.app.widget

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.GlanceTheme
import androidx.glance.LocalSize
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.SizeMode
import androidx.glance.appwidget.action.actionRunCallback
import androidx.glance.appwidget.cornerRadius
import androidx.glance.appwidget.provideContent
import androidx.glance.background
import androidx.glance.layout.Alignment
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.layout.width
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import net.timehex.app.sync.TrackingSnapshot

/** What's running, and one tap to change it: stop a forgotten flow, or start one from a recent bucket. */
class CurrentFlowWidget : GlanceAppWidget() {
    override val sizeMode = SizeMode.Responsive(setOf(SMALL, MEDIUM))

    override suspend fun provideGlance(context: Context, id: GlanceId) {
        Widgets.prime(context)
        provideContent {
            val state by Widgets.state.collectAsState()
            GlanceTheme {
                WidgetContainer {
                    val current = state ?: return@WidgetContainer
                    val flow = current.snapshot.flow
                    when {
                        current.isSignedOut -> SignedOutContent()
                        flow != null -> Running(flow, current)
                        else -> Idle(current)
                    }
                }
            }
        }
    }

    override suspend fun providePreview(context: Context, widgetCategory: Int) {
        val sample = WidgetPreviews.state()
        provideContent {
            GlanceTheme {
                WidgetContainer { Running(checkNotNull(sample.snapshot.flow), sample, ticking = false) }
            }
        }
    }

    @Composable
    private fun Running(flow: TrackingSnapshot.Flow, state: WidgetState, ticking: Boolean = true) {
        val medium = LocalSize.current.width >= MEDIUM.width
        Column(modifier = GlanceModifier.fillMaxSize()) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                BucketDot(flow.colorHex)
                Spacer(GlanceModifier.width(6.dp))
                Text(
                    flow.bucketName,
                    style = TextStyle(color = WidgetColors.label, fontSize = 14.sp, fontWeight = FontWeight.Bold),
                    maxLines = 1,
                )
            }
            FlowTimer(flow.startedAtMillis, ticking = ticking)
            if (medium && flow.description != null) {
                Text(flow.description, style = TextStyle(color = WidgetColors.secondary, fontSize = 12.sp), maxLines = 1)
            }
            Spacer(GlanceModifier.defaultWeight())
            Row(verticalAlignment = Alignment.CenterVertically, modifier = GlanceModifier.fillMaxWidth()) {
                Text(
                    "■ Stop",
                    style = TextStyle(color = WidgetColors.danger, fontSize = 12.sp, fontWeight = FontWeight.Bold),
                    modifier = GlanceModifier
                        .background(WidgetColors.tint("#dc2626", 0.18f))
                        .cornerRadius(14.dp)
                        .padding(horizontal = 12.dp, vertical = 6.dp)
                        .clickable(actionRunCallback<StopFlowAction>()),
                )
                if (state.isFromCache(TrackingSnapshot.Part.Flow)) {
                    Spacer(GlanceModifier.width(8.dp))
                    StaleBadge(state.snapshot.cacheDate(TrackingSnapshot.Part.Flow))
                }
            }
        }
    }

    @Composable
    private fun Idle(state: WidgetState) {
        val medium = LocalSize.current.width >= MEDIUM.width
        val buckets = state.snapshot.quickStartBuckets.take(if (medium) 4 else 2)
        Column(modifier = GlanceModifier.fillMaxSize()) {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = GlanceModifier.fillMaxWidth()) {
                Text(
                    "Not tracking",
                    style = TextStyle(color = WidgetColors.secondary, fontSize = 14.sp, fontWeight = FontWeight.Bold),
                    modifier = GlanceModifier.defaultWeight(),
                )
                if (state.isFromCache(TrackingSnapshot.Part.Flow)) {
                    StaleBadge(state.snapshot.cacheDate(TrackingSnapshot.Part.Flow))
                }
            }
            Spacer(GlanceModifier.height(6.dp))
            if (buckets.isEmpty()) {
                Text(
                    "Start a flow in the app to see your buckets here.",
                    style = TextStyle(color = WidgetColors.secondary, fontSize = 12.sp),
                )
            } else if (medium) {
                buckets.chunked(2).forEach { row ->
                    Row(modifier = GlanceModifier.fillMaxWidth().padding(bottom = 6.dp)) {
                        row.forEachIndexed { index, bucket ->
                            if (index > 0) Spacer(GlanceModifier.width(6.dp))
                            QuickStartTile(bucket, GlanceModifier.defaultWeight())
                        }
                        if (row.size == 1) {
                            Spacer(GlanceModifier.width(6.dp))
                            Spacer(GlanceModifier.defaultWeight())
                        }
                    }
                }
            } else {
                buckets.forEach { bucket ->
                    QuickStartTile(bucket, GlanceModifier.fillMaxWidth())
                    Spacer(GlanceModifier.height(6.dp))
                }
            }
        }
    }

    companion object {
        val SMALL = DpSize(110.dp, 110.dp)
        val MEDIUM = DpSize(250.dp, 110.dp)
    }
}
