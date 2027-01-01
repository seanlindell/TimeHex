package net.timehex.app.widget

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PathMeasure
import android.os.Build
import android.os.SystemClock
import android.text.format.DateUtils
import android.widget.RemoteViews
import androidx.compose.runtime.Composable
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asAndroidPath
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.edit
import androidx.core.graphics.createBitmap
import androidx.glance.GlanceModifier
import androidx.glance.LocalContext
import androidx.glance.action.ActionParameters
import androidx.glance.action.actionParametersOf
import androidx.glance.action.actionStartActivity
import androidx.glance.action.clickable
import androidx.glance.appwidget.AndroidRemoteViews
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetManager
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.LinearProgressIndicator
import androidx.glance.appwidget.action.ActionCallback
import androidx.glance.appwidget.action.actionRunCallback
import androidx.glance.appwidget.appWidgetBackground
import androidx.glance.appwidget.cornerRadius
import androidx.glance.appwidget.updateAll
import androidx.glance.background
import androidx.glance.color.ColorProvider
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.layout.size
import androidx.glance.layout.width
import androidx.glance.layout.wrapContentSize
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import androidx.glance.unit.ColorProvider
import kotlinx.coroutines.flow.MutableStateFlow
import net.timehex.app.BuildConfig
import net.timehex.app.MainActivity
import net.timehex.app.R
import net.timehex.app.format.CompletionGradient
import net.timehex.app.format.HexColor
import net.timehex.app.graph
import net.timehex.app.model.GoalStatusValue
import net.timehex.app.notify.handOff
import net.timehex.app.notify.toast
import net.timehex.app.sync.TrackingSnapshot
import net.timehex.app.ui.components.hexagonPath
import net.timehex.app.ui.components.scoreText
import net.timehex.app.ui.theme.Palette
import net.timehex.app.ui.theme.ThemeColor
import net.timehex.app.ui.theme.UserColor
import net.timehex.app.ui.theme.parsedColor

/** What every widget draws: the cached snapshot and whether it can be trusted as current. */
data class WidgetState(
    val snapshot: TrackingSnapshot,
    val isSignedOut: Boolean,
    val isOffline: Boolean,
) {
    fun isFromCache(part: TrackingSnapshot.Part) = isOffline || snapshot.isStale(part)

    companion object {
        fun read(context: Context): WidgetState {
            val graph = context.graph
            val signedOut = !graph.isSignedIn || graph.snapshots.isRejected
            return WidgetState(
                snapshot = if (signedOut) TrackingSnapshot.Empty else graph.snapshots.load() ?: TrackingSnapshot.Empty,
                isSignedOut = signedOut,
                isOffline = graph.surfaces.isOffline,
            )
        }
    }
}

/**
 * Invented data for the widget picker's previews (Android 15 and later), so
 * the picker shows what a widget looks like instead of the app icon. Never an
 * account's own data: the picker is visible to anyone holding the phone.
 */
internal object WidgetPreviews {
    fun state(now: Long = System.currentTimeMillis()) = WidgetState(
        snapshot = TrackingSnapshot(
            flow = TrackingSnapshot.Flow(
                bucketName = "Deep Work",
                colorHex = "#2563eb",
                description = "Drafting the proposal",
                startedAtMillis = now - 42 * 60_000L,
            ),
            goals = listOf(
                TrackingSnapshot.Goal(1, "Focus time", "FOCS", "#2563eb", GoalStatusValue.Incomplete, 0.7, "2:48:00"),
                TrackingSnapshot.Goal(2, "Move daily", "MOVE", "#16a34a", GoalStatusValue.Complete, 1.0, "45:00"),
                TrackingSnapshot.Goal(3, "Read", "READ", "#9333ea", GoalStatusValue.Incomplete, 0.4, "12:00"),
            ),
            overallPercentage = 72.0,
            quickStartBuckets = listOf(
                TrackingSnapshot.QuickStartBucket(1, "Deep Work", "WRK", "#2563eb"),
                TrackingSnapshot.QuickStartBucket(2, "Exercise", "EXR", "#16a34a"),
                TrackingSnapshot.QuickStartBucket(3, "Reading", "RDG", "#9333ea"),
                TrackingSnapshot.QuickStartBucket(4, "Chores", "CHR", "#ca8a04"),
            ),
            capturedAtMillis = now,
            flowCapturedAtMillis = now,
            goalsCapturedAtMillis = now,
        ),
        isSignedOut = false,
        isOffline = false,
    )

    /**
     * Hands the system the generated previews. It rate-limits this, so it is
     * done once per installed version, and retried at the next launch when
     * the system refused.
     */
    suspend fun publish(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) return
        val prefs = context.getSharedPreferences("timehex.widgets", Context.MODE_PRIVATE)
        val version = BuildConfig.VERSION_CODE
        if (prefs.getInt(PUBLISHED_VERSION, -1) == version) return
        val manager = GlanceAppWidgetManager(context)
        val results = listOf(CurrentFlowWidgetReceiver::class, GoalCompletionWidgetReceiver::class).map {
            manager.setWidgetPreviews(it)
        }
        if (results.all { it == GlanceAppWidgetManager.SET_WIDGET_PREVIEWS_RESULT_SUCCESS }) {
            prefs.edit { putInt(PUBLISHED_VERSION, version) }
        }
    }

    private const val PUBLISHED_VERSION = "previewsPublishedVersion"
}

/**
 * Widgets draw from the snapshot cache; the app, the background refresh and
 * the widget buttons fetch and then call [updateAll]. The state is a flow so a
 * widget session that's still open recomposes with the new reading.
 */
object Widgets {
    internal val state = MutableStateFlow<WidgetState?>(null)

    internal fun prime(context: Context) {
        state.value = WidgetState.read(context)
    }

    suspend fun updateAll(context: Context) {
        prime(context)
        CurrentFlowWidget().updateAll(context)
        GoalCompletionWidget().updateAll(context)
    }
}

internal val BucketIdKey = ActionParameters.Key<Int>("bucketId")
internal val BucketNameKey = ActionParameters.Key<String>("bucketName")

class QuickStartAction : ActionCallback {
    override suspend fun onAction(context: Context, glanceId: androidx.glance.GlanceId, parameters: ActionParameters) {
        val id = parameters[BucketIdKey] ?: return
        val name = parameters[BucketNameKey].orEmpty()
        handOff {
            val outcome = context.graph.actions.start(id, name)
            if (!outcome.succeeded) toast(context, outcome.message)
        }
    }
}

class StopFlowAction : ActionCallback {
    override suspend fun onAction(context: Context, glanceId: androidx.glance.GlanceId, parameters: ActionParameters) {
        handOff { toast(context, context.graph.actions.stop().message) }
    }
}

abstract class TimeHexWidgetReceiver : GlanceAppWidgetReceiver() {
    /** The first widget placed asks for a reading rather than waiting for the next poll. */
    override fun onEnabled(context: Context) {
        super.onEnabled(context)
        if (context.graph.isSignedIn) context.graph.refreshScheduler.refreshSoon()
    }
}

class CurrentFlowWidgetReceiver : TimeHexWidgetReceiver() {
    override val glanceAppWidget: GlanceAppWidget = CurrentFlowWidget()
}

class GoalCompletionWidgetReceiver : TimeHexWidgetReceiver() {
    override val glanceAppWidget: GlanceAppWidget = GoalCompletionWidget()
}

// Shared pieces

/** The app's palette. The home screen decides light or dark, so each colour carries both. */
internal object WidgetColors {
    private val palette = Palette.Emerald

    val background = provider(palette.panel)
    val label = provider(palette.highlighted)
    val secondary = provider(palette.muted)
    val danger = provider(palette.error)
    val over = provider(palette.warning)
    val primary = provider(palette.primary)
    val unassigned = provider(palette.unassigned)
    val track = provider(palette.inset)
    val dangerTint = ColorProvider(day = palette.error.of(false).copy(alpha = 0.1f), night = palette.error.of(true).copy(alpha = 0.18f))

    private fun provider(color: ThemeColor) = ColorProvider(day = color.of(false), night = color.of(true))

    fun bucket(hex: String?): ColorProvider = parsedColor(hex)?.let { ColorProvider(it) } ?: unassigned

    /** A bucket's colour as text ([UserColor.ink]). */
    fun ink(hex: String?): ColorProvider = ColorProvider(
        day = UserColor.ink(parsedColor(hex) ?: palette.unassigned.of(false), dark = false),
        night = UserColor.ink(parsedColor(hex) ?: palette.unassigned.of(true), dark = true),
    )

    fun tint(hex: String?): ColorProvider = ColorProvider(
        day = (parsedColor(hex) ?: palette.unassigned.of(false)).copy(alpha = 0.14f),
        night = (parsedColor(hex) ?: palette.unassigned.of(true)).copy(alpha = 0.22f),
    )
}

@Composable
internal fun WidgetContainer(content: @Composable () -> Unit) {
    Box(
        modifier = GlanceModifier
            .fillMaxSize()
            .appWidgetBackground()
            .background(WidgetColors.background)
            .cornerRadius(20.dp)
            .padding(12.dp)
            .clickable(actionStartActivity<MainActivity>()),
    ) { content() }
}

/** An invitation to open the app, not an error. */
@Composable
internal fun SignedOutContent() {
    Column(
        modifier = GlanceModifier.fillMaxSize(),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text("Open TimeHex to sign in", style = TextStyle(color = WidgetColors.secondary, fontSize = 13.sp))
    }
}

/** Marks a reading from the cache, so an hour-old flow doesn't claim to be live. */
@Composable
internal fun StaleBadge(capturedAt: java.time.Instant?) {
    val text = capturedAt?.let {
        DateUtils.getRelativeTimeSpanString(it.toEpochMilli(), System.currentTimeMillis(), DateUtils.MINUTE_IN_MILLIS).toString()
    } ?: "Offline"
    Text("⚠ $text", style = TextStyle(color = WidgetColors.secondary, fontSize = 10.sp), maxLines = 1)
}

@Composable
internal fun BucketDot(hex: String?, size: Int = 10) {
    Box(modifier = GlanceModifier.size(size.dp).cornerRadius((size / 2).dp).background(WidgetColors.bucket(hex))) {}
}

/** Elapsed time that the system advances every second, so no update is spent on it. */
@Composable
internal fun FlowTimer(startedAtMillis: Long, textSizeSp: Float = 26f, ticking: Boolean = true) {
    val context = LocalContext.current
    val views = RemoteViews(context.packageName, R.layout.widget_chronometer).apply {
        val base = SystemClock.elapsedRealtime() - (System.currentTimeMillis() - startedAtMillis)
        setChronometer(R.id.chronometer, base, null, ticking)
        setTextViewTextSize(R.id.chronometer, android.util.TypedValue.COMPLEX_UNIT_SP, textSizeSp)
    }
    // Sized to its text: left to Glance, the frame around a RemoteViews fills
    // the column and pushes everything below the timer out of the widget.
    AndroidRemoteViews(views, GlanceModifier.wrapContentSize())
}

@Composable
internal fun QuickStartTile(bucket: TrackingSnapshot.QuickStartBucket, modifier: GlanceModifier = GlanceModifier) {
    Row(
        modifier = modifier
            .background(WidgetColors.tint(bucket.colorHex))
            .cornerRadius(8.dp)
            .padding(horizontal = 8.dp, vertical = 6.dp)
            .clickable(
                actionRunCallback<QuickStartAction>(actionParametersOf(BucketIdKey to bucket.id, BucketNameKey to bucket.name)),
            ),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text("▶", style = TextStyle(color = WidgetColors.ink(bucket.colorHex), fontSize = 10.sp))
        Spacer(GlanceModifier.width(6.dp))
        Text(
            bucket.name,
            style = TextStyle(color = WidgetColors.label, fontSize = 12.sp, fontWeight = FontWeight.Medium),
            maxLines = 1,
        )
    }
}

@Composable
internal fun GoalRow(goal: TrackingSnapshot.Goal) {
    val tint = when (goal.status) {
        net.timehex.app.model.GoalStatusValue.Over -> WidgetColors.over
        net.timehex.app.model.GoalStatusValue.Fail -> WidgetColors.danger
        else -> HexColor.parse(goal.colorHex)?.let { ColorProvider(Color(it)) } ?: WidgetColors.primary
    }
    Row(modifier = GlanceModifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(
            goal.code,
            style = TextStyle(color = WidgetColors.ink(goal.colorHex), fontSize = 11.sp, fontWeight = FontWeight.Bold),
            maxLines = 1,
            modifier = GlanceModifier.width(40.dp),
        )
        LinearProgressIndicator(
            progress = goal.barFraction.toFloat(),
            modifier = GlanceModifier.defaultWeight().height(5.dp),
            color = tint,
            backgroundColor = WidgetColors.track,
        )
        Spacer(GlanceModifier.width(6.dp))
        Text(goal.formattedDuration, style = TextStyle(color = WidgetColors.secondary, fontSize = 11.sp), maxLines = 1)
    }
}

/** The score's hexagon as a bitmap: Glance can't draw paths. The same shape and colours as in the app. */
internal fun scoreBitmap(percentage: Double?, night: Boolean, widthPx: Int = 240): Bitmap {
    val heightPx = (widthPx * 1.06f).toInt()
    val bitmap = createBitmap(widthPx, heightPx)
    val canvas = Canvas(bitmap)
    val hexagon = hexagonPath(Size(widthPx.toFloat(), heightPx.toFloat())).asAndroidPath()
    val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = widthPx * 0.09f
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
        color = Palette.Emerald.inset.of(night).toArgb()
    }
    canvas.drawPath(hexagon, paint)
    val fraction = ((percentage ?: 0.0) / 100).coerceIn(0.0, 1.0)
    if (fraction > 0) {
        val measure = PathMeasure(hexagon, false)
        val filled = Path()
        measure.getSegment(0f, (measure.length * fraction).toFloat(), filled, true)
        paint.color = CompletionGradient.argb(percentage ?: 0.0)
        canvas.drawPath(filled, paint)
    }
    return bitmap
}

internal fun percentText(percentage: Double?) = percentage?.let { scoreText(it) } ?: "—"
