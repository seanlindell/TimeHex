package net.timehex.app

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.runtime.CompositionLocalProvider
import androidx.core.content.ContextCompat
import androidx.core.content.edit
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.launch
import net.timehex.app.ui.AppRoot
import net.timehex.app.ui.LocalAppScope
import net.timehex.app.ui.theme.TimeHexAppTheme

class MainActivity : ComponentActivity() {
    private val viewModel: MainViewModel by viewModels()

    private val notificationPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        // The flow notification appears as soon as it may.
        if (granted) viewModel.graph.refreshScheduler.refreshSoon()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        if (savedInstanceState == null) intent?.let(::handle)
        setContent {
            TimeHexAppTheme {
                CompositionLocalProvider(LocalAppScope provides viewModel.viewModelScope) {
                    AppRoot(viewModel, ::requestNotificationPermission)
                }
            }
        }
    }

    override fun onStart() {
        super.onStart()
        // Opening the app brings back a running flow's notification the user
        // swiped away; background reads leave it away (FlowNotificationState).
        if (restarting) {
            restarting = false
        } else {
            val graph = viewModel.graph
            graph.surfaces.notifier.reshow(graph.snapshots.load()?.flow)
        }
    }

    override fun onStop() {
        super.onStop()
        restarting = isChangingConfigurations
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handle(intent)
    }

    private fun handle(intent: Intent) {
        val data = intent.data ?: return
        when {
            data.scheme == "net.timehex.app" ->
                viewModel.viewModelScope.launch { viewModel.session.finishBrowserSignIn(data.toString()) }
            data.scheme == "timehex" && data.host == "track" ->
                viewModel.handle(PendingLink.Track(pickBucket = data.getQueryParameter("pick") == "bucket"))
            (data.scheme == "https" || data.scheme == "http") && data.path == "/verifyemail" ->
                viewModel.handle(PendingLink.VerifyEmail(data.toString()))
        }
    }

    /**
     * Asks once, the first time a flow starts or the Track tab shows one
     * running: that's when the ongoing notification has something to show, so
     * the request makes sense.
     */
    private fun requestNotificationPermission() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) return
        val prefs = viewModel.graph.prefs
        if (prefs.getBoolean(ASKED, false)) return
        prefs.edit { putBoolean(ASKED, true) }
        notificationPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
    }

    private companion object {
        const val ASKED = "timehex.notificationPermissionAsked"

        // A rotation stops this activity and starts a new one; that isn't the app opening.
        var restarting = false
    }
}
