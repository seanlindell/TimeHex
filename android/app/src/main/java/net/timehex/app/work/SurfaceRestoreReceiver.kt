package net.timehex.app.work

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import net.timehex.app.graph

/**
 * A reboot or an app update takes the running-flow notification down, and the
 * periodic poll might not run for another quarter of an hour. Reading the flow
 * once straight away puts the notification and the widgets back.
 */
class SurfaceRestoreReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED && intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
        val graph = context.graph
        if (graph.isSignedIn) graph.refreshScheduler.refreshSoon()
    }
}
