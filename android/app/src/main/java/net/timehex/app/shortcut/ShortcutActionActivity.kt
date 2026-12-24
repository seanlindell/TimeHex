package net.timehex.app.shortcut

import android.app.Activity
import android.os.Bundle
import androidx.core.content.pm.ShortcutManagerCompat
import kotlinx.coroutines.launch
import net.timehex.app.graph
import net.timehex.app.notify.BackgroundScope
import net.timehex.app.notify.toast

/**
 * Runs a launcher shortcut's action without opening the app, as the iOS
 * Siri intents do: stop the running flow, or start one in a bucket.
 */
class ShortcutActionActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val context = applicationContext
        val graph = context.graph
        val bucketId = intent.getIntExtra(EXTRA_BUCKET_ID, -1)
        when (intent.action) {
            ACTION_STOP_FLOW -> {
                ShortcutManagerCompat.reportShortcutUsed(context, STOP_SHORTCUT_ID)
                BackgroundScope.launch { toast(context, graph.actions.stop().message) }
            }
            // A pinned copy outlives sign-out; on another server its bucket id names someone else's bucket.
            ACTION_START_FLOW -> if (intent.getStringExtra(EXTRA_SERVER) != graph.serverSelection.environment.credentialScope) {
                BackgroundScope.launch { toast(context, "That shortcut is for another TimeHex server.") }
            } else if (bucketId > 0) {
                BucketShortcuts.reportUsed(context, bucketId)
                BackgroundScope.launch { toast(context, graph.actions.start(bucketId, intent.getStringExtra(EXTRA_BUCKET_NAME).orEmpty()).message) }
            }
        }
        finish()
    }

    companion object {
        const val ACTION_STOP_FLOW = "net.timehex.app.action.STOP_FLOW"
        const val ACTION_START_FLOW = "net.timehex.app.action.START_FLOW"
        const val EXTRA_BUCKET_ID = "bucketId"
        const val EXTRA_BUCKET_NAME = "bucketName"
        const val EXTRA_SERVER = "server"

        /** The static shortcut's id in `res/xml/shortcuts.xml`. */
        private const val STOP_SHORTCUT_ID = "stop"
    }
}
