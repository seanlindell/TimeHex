package net.timehex.app.notify

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.os.Build
import android.widget.Toast
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.core.content.edit
import androidx.core.net.toUri
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import net.timehex.app.MainActivity
import net.timehex.app.R
import net.timehex.app.format.HexColor
import net.timehex.app.graph
import net.timehex.app.shortcut.BucketShortcuts
import net.timehex.app.sync.TrackingSnapshot
import net.timehex.app.sync.TrackingSurfaces
import net.timehex.app.widget.WidgetState
import net.timehex.app.widget.Widgets

/**
 * The running flow as an ongoing notification: bucket, description, a
 * system-advanced timer, Stop and Refresh. Android's counterpart to the iOS
 * Live Activity, and promoted to a status-bar chip on Android 16 where the
 * system allows it.
 *
 * Stateless like the iOS controller: `sync` is idempotent, so calling it after
 * any read of the flow leaves the notification matching the server.
 */
class FlowNotifier(private val context: Context) {
    private val state = FlowNotificationState(context.getSharedPreferences("timehex.notify", Context.MODE_PRIVATE))

    fun createChannel() {
        val channel = NotificationChannel(
            CHANNEL,
            context.getString(R.string.channel_flow_name),
            NotificationManager.IMPORTANCE_LOW,
        ).apply {
            description = context.getString(R.string.channel_flow_description)
            setShowBadge(false)
        }
        context.getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
    }

    val canPost: Boolean
        get() = (
            Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
                ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
            ) && NotificationManagerCompat.from(context).areNotificationsEnabled()

    fun sync(flow: TrackingSnapshot.Flow?) {
        val manager = NotificationManagerCompat.from(context)
        if (flow == null) {
            manager.cancel(NOTIFICATION_ID)
            state.stopped()
            return
        }
        if (!state.shows(flow) || !canPost) return
        try {
            manager.notify(NOTIFICATION_ID, build(flow))
        } catch (_: SecurityException) {
            // Permission revoked between the check and the post.
        }
    }

    private fun build(flow: TrackingSnapshot.Flow) = NotificationCompat.Builder(context, CHANNEL)
        .setSmallIcon(R.drawable.ic_timehex_mark)
        .setContentTitle(flow.bucketName)
        .setContentText(flow.description)
        .setWhen(flow.startedAtMillis)
        .setShowWhen(true)
        .setUsesChronometer(true)
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setSilent(true)
        .setCategory(NotificationCompat.CATEGORY_STOPWATCH)
        // The bucket and description can be private, so a lock screen set to
        // hide sensitive content shows only that a timer is running.
        .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
        .setPublicVersion(lockScreenVersion(flow))
        .setColor(HexColor.parse(flow.colorHex) ?: context.getColor(R.color.brand))
        .setRequestPromotedOngoing(true)
        .setContentIntent(openApp())
        .setDeleteIntent(action(ACTION_DISMISSED, FlowNotificationState.keyOf(flow)))
        .addAction(0, "Stop", action(ACTION_STOP))
        .addAction(0, "Refresh", action(ACTION_REFRESH))
        .build()

    private fun lockScreenVersion(flow: TrackingSnapshot.Flow) = NotificationCompat.Builder(context, CHANNEL)
        .setSmallIcon(R.drawable.ic_timehex_mark)
        .setContentTitle(context.getString(R.string.notification_flow_public_title))
        .setWhen(flow.startedAtMillis)
        .setShowWhen(true)
        .setUsesChronometer(true)
        .setCategory(NotificationCompat.CATEGORY_STOPWATCH)
        .setColor(context.getColor(R.color.brand))
        .build()

    private fun openApp(): PendingIntent = PendingIntent.getActivity(
        context,
        0,
        Intent(context, MainActivity::class.java).setAction(Intent.ACTION_VIEW)
            .setData("timehex://track".toUri())
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

    private fun action(action: String, flowKey: String? = null): PendingIntent = PendingIntent.getBroadcast(
        context,
        action.hashCode(),
        Intent(context, FlowActionReceiver::class.java).setAction(action).putExtra(EXTRA_FLOW, flowKey),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

    /** The app came forward: a running flow's notification the user swiped away comes back. */
    fun reshow(flow: TrackingSnapshot.Flow?) {
        state.appOpened()
        if (flow != null) sync(flow)
    }

    internal fun dismissed(flowKey: String) = state.swiped(flowKey)

    companion object {
        const val CHANNEL = "flow"
        private const val NOTIFICATION_ID = 1
        const val ACTION_STOP = "net.timehex.app.notify.STOP"
        const val ACTION_REFRESH = "net.timehex.app.notify.REFRESH"
        const val ACTION_DISMISSED = "net.timehex.app.notify.DISMISSED"
        const val EXTRA_FLOW = "flow"
    }
}

/**
 * Whether the running flow's notification belongs on screen. Android lets the
 * user swipe it away even though it's ongoing; every background read (the poll,
 * a widget, the notification's own Refresh) then leaves that flow's
 * notification away, even after the flow is edited in place elsewhere. Opening
 * the app, stopping the flow or a different flow (a switch or a split makes a
 * new one) brings it back.
 */
class FlowNotificationState(private val prefs: SharedPreferences) {
    /** Whether a read that found `flow` running should post its notification. */
    fun shows(flow: TrackingSnapshot.Flow) = prefs.getString(SWIPED, null) != keyOf(flow)

    fun swiped(flowKey: String) = prefs.edit { putString(SWIPED, flowKey) }

    fun appOpened() = forget()

    fun stopped() = forget()

    private fun forget() = prefs.edit {
        remove(SWIPED)
        remove(SWIPED_BY_START)
    }

    companion object {
        /** The server's flow id; a snapshot written before ids were kept falls back to the start. */
        fun keyOf(flow: TrackingSnapshot.Flow) = flow.id?.let { "id:$it" } ?: "start:${flow.startedAtMillis}"

        private const val SWIPED = "swipedFlow"

        // What an earlier build recorded (the start time); removed with the rest.
        private const val SWIPED_BY_START = "dismissedFlowStart"
    }
}

/** The notification's buttons. Runs the request off the main thread and toasts the outcome. */
class FlowActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val graph = context.graph
        when (intent.action) {
            FlowNotifier.ACTION_DISMISSED -> {
                intent.getStringExtra(FlowNotifier.EXTRA_FLOW)?.let(graph.surfaces.notifier::dismissed)
                return
            }
            FlowNotifier.ACTION_STOP, FlowNotifier.ACTION_REFRESH -> Unit
            else -> return
        }
        val pending = goAsync()
        BackgroundScope.launch {
            val action = async { if (intent.action == FlowNotifier.ACTION_STOP) graph.actions.stop() else graph.actions.refresh() }
            // goAsync() lends the receiver less time than a hung connection's
            // timeouts and retries can take, so the receiver lets go at the
            // budget and the request finishes on its own.
            try {
                withTimeoutOrNull(RECEIVER_BUDGET_MILLIS) { action.join() }
            } finally {
                pending.finish()
            }
            toast(context, action.await().message)
        }
    }
}

/** For work a receiver or widget hands off; each piece of work bounds itself with its own timeouts. */
val BackgroundScope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

/** How long a receiver's goAsync() window is held for a request, well inside the system's broadcast timeout. */
const val RECEIVER_BUDGET_MILLIS = 8_000L

/**
 * Runs [work] in [BackgroundScope], waiting for it at most [RECEIVER_BUDGET_MILLIS].
 * Glance runs a widget's action inside its receiver's goAsync() window, which a
 * hung connection's timeouts and retries outlast, so the action returns at the
 * budget and the request finishes on its own.
 */
suspend fun handOff(work: suspend () -> Unit) {
    val job = BackgroundScope.launch { work() }
    withTimeoutOrNull(RECEIVER_BUDGET_MILLIS) { job.join() }
}

suspend fun toast(context: Context, message: String) = withContext(Dispatchers.Main) {
    Toast.makeText(context.applicationContext, message, Toast.LENGTH_SHORT).show()
}

/** The production surfaces: the notification, the widgets, the offline flag widgets badge. */
class AndroidTrackingSurfaces(private val context: Context) : TrackingSurfaces {
    val notifier = FlowNotifier(context)
    private val prefs = context.getSharedPreferences("timehex.widgets", Context.MODE_PRIVATE)

    fun createChannels() = notifier.createChannel()

    override suspend fun showFlow(flow: TrackingSnapshot.Flow?) = notifier.sync(flow)

    /** The widgets, and the launcher shortcuts that offer the same quick-start buckets. */
    override suspend fun reloadWidgets() {
        Widgets.updateAll(context)
        val state = WidgetState.read(context)
        BucketShortcuts.sync(
            context,
            state.snapshot.quickStartBuckets,
            signedIn = !state.isSignedOut,
            server = context.graph.serverSelection.environment.credentialScope,
        )
    }

    override fun setOffline(offline: Boolean) = prefs.edit { putBoolean(OFFLINE, offline) }

    val isOffline: Boolean get() = prefs.getBoolean(OFFLINE, false)

    private companion object {
        const val OFFLINE = "offline"
    }
}
