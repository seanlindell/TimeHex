package net.timehex.app.work

import android.content.Context
import android.content.SharedPreferences
import androidx.core.content.edit
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import net.timehex.app.graph
import java.util.concurrent.TimeUnit

/**
 * Keeps the widgets and the flow notification honest about a flow started or
 * stopped somewhere TimeHex can't see (the web, another device). TimeHex has
 * no push channel, so this polls: every 15 minutes while a flow runs, every 30
 * while idle, only while signed in.
 */
class FlowRefreshWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val graph = applicationContext.graph
        // A refused token stays refused; the poll resumes once the app signs in again.
        val client = graph.backgroundClient()?.takeUnless { graph.snapshots.isRejected } ?: run {
            graph.refreshScheduler.cancel()
            return Result.success()
        }
        val snapshot = graph.sync.refresh(client)
        if (snapshot != null) graph.refreshScheduler.schedule(isRunning = snapshot.flow != null)
        return Result.success()
    }
}

class FlowRefreshScheduler(context: Context) {
    private val context = context.applicationContext
    private val prefs = context.getSharedPreferences("timehex.work", Context.MODE_PRIVATE)

    private val constraints = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()
    private val pacing = RequestedRefreshPacing(prefs)

    /** Replaces the periodic poll only when its cadence changes, so a steady state isn't rescheduled. */
    fun schedule(isRunning: Boolean) {
        val minutes = if (isRunning) 15L else 30L
        val policy = if (prefs.getLong(INTERVAL, 0) == minutes) ExistingPeriodicWorkPolicy.KEEP else ExistingPeriodicWorkPolicy.UPDATE
        val request = PeriodicWorkRequestBuilder<FlowRefreshWorker>(minutes, TimeUnit.MINUTES)
            .setConstraints(constraints)
            .build()
        WorkManager.getInstance(context).enqueueUniquePeriodicWork(PERIODIC, policy, request)
        prefs.edit { putLong(INTERVAL, minutes) }
    }

    /**
     * Starts the poll if nothing is scheduled, as after a sign-in. The first run
     * comes at once and sets the cadence itself, so this doesn't wait for the
     * Track tab's first load, which leaving the tab cancels.
     */
    fun ensureScheduled() {
        if (!prefs.contains(INTERVAL)) schedule(isRunning = false)
    }

    /** One refresh as soon as there's a network, e.g. when a widget is first placed. */
    fun refreshSoon() {
        val request = OneTimeWorkRequestBuilder<FlowRefreshWorker>().setConstraints(constraints).build()
        WorkManager.getInstance(context).enqueueUniqueWork(ONCE, ExistingWorkPolicy.REPLACE, request)
    }

    /** A read another app asked for (AutomationRefreshReceiver), paced because any app can ask. */
    fun refreshOnRequest() {
        val delay = pacing.delayFor(System.currentTimeMillis())
        if (delay == 0L) return refreshSoon()
        val request = OneTimeWorkRequestBuilder<FlowRefreshWorker>()
            .setConstraints(constraints)
            .setInitialDelay(delay, TimeUnit.MILLISECONDS)
            .build()
        WorkManager.getInstance(context).enqueueUniqueWork(REQUESTED, ExistingWorkPolicy.KEEP, request)
    }

    fun cancel() {
        WorkManager.getInstance(context).cancelUniqueWork(PERIODIC)
        WorkManager.getInstance(context).cancelUniqueWork(ONCE)
        WorkManager.getInstance(context).cancelUniqueWork(REQUESTED)
        prefs.edit { remove(INTERVAL) }
    }

    private companion object {
        const val PERIODIC = "timehex.flowRefresh"
        const val ONCE = "timehex.flowRefreshOnce"
        const val REQUESTED = "timehex.flowRefreshRequested"
        const val INTERVAL = "intervalMinutes"
    }
}

/**
 * Paces the refreshes other apps ask for. Any app on the phone can ask, as often
 * as it likes, so one ask per window reads at once and the window's later asks
 * fold into a single read at its end: the last ask is still answered, and a
 * stream of asks costs at most two reads a window.
 */
class RequestedRefreshPacing(private val prefs: SharedPreferences) {
    /** How long the read asked for at `now` waits: zero to read at once. */
    fun delayFor(now: Long): Long {
        val elapsed = now - prefs.getLong(LAST, now - WINDOW_MILLIS)
        // Outside the window, or a clock set back: read now and start a new window.
        if (elapsed !in 0 until WINDOW_MILLIS) {
            prefs.edit { putLong(LAST, now) }
            return 0
        }
        return WINDOW_MILLIS - elapsed
    }

    companion object {
        const val WINDOW_MILLIS = 10_000L
        private const val LAST = "lastRequestedRefresh"
    }
}
