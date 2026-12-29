package net.timehex.app.work

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import net.timehex.app.graph

/**
 * Lets an automation app (Tasker, MacroDroid) ask TimeHex to re-read the
 * running flow, for instance right after it started one through the API:
 * TimeHex has no push channel yet (#205), so otherwise the phone catches up at
 * the next poll.
 *
 * Exported, so any app on the phone can send it. All it can do is schedule the
 * same read the background poll makes: it changes no timer, returns nothing to
 * the sender, and a stream of requests is paced (RequestedRefreshPacing).
 */
class AutomationRefreshReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != ACTION_REFRESH) return
        val graph = context.graph
        if (graph.isSignedIn) graph.refreshScheduler.refreshOnRequest()
    }

    companion object {
        const val ACTION_REFRESH = "net.timehex.app.action.REFRESH"
    }
}
