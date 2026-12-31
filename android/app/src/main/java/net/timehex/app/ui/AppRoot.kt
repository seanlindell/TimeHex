package net.timehex.app.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CalendarMonth
import androidx.compose.material.icons.filled.PlayCircle
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.TrackChanges
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.LifecycleResumeEffect
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import net.timehex.app.MainViewModel
import net.timehex.app.PendingLink
import net.timehex.app.auth.SessionStore
import net.timehex.app.ui.auth.AwaitingVerificationRoot
import net.timehex.app.ui.auth.SignedOutRoot
import net.timehex.app.ui.auth.VersionMismatchRoot
import net.timehex.app.ui.nav.Tab
import net.timehex.app.ui.theme.TimeHexTheme
import net.timehex.app.ui.track.TrackScreen

/** Which surface the session's state calls for, as iOS's `RootView`. */
@Composable
fun AppRoot(viewModel: MainViewModel, requestNotificationPermission: () -> Unit) {
    val session = viewModel.session
    val scope = LocalAppScope.current
    val signedIn = session.state == SessionStore.State.SignedIn

    // The account's zone can change on the web; re-read it whenever the app comes forward.
    LifecycleResumeEffect(signedIn, session.client) {
        val job = if (signedIn) scope.launch { viewModel.graph.timeZones.refresh(session.client) } else null
        onPauseOrDispose { job?.cancel() }
    }

    // So can its other settings. Also when a connection returns, in case that read is the one that failed.
    LifecycleResumeEffect(signedIn, session.client, viewModel.graph.network.reconnectCount) {
        val job = if (signedIn) scope.launch { viewModel.graph.settings.refresh(session.client) } else null
        onPauseOrDispose { job?.cancel() }
    }

    // A server can be updated, or rolled back, under a signed-in app.
    LifecycleResumeEffect(session.client, viewModel.graph.network.reconnectCount) {
        val job = scope.launch { session.checkServerVersion() }
        onPauseOrDispose { job.cancel() }
    }

    session.versionMismatch?.let {
        VersionMismatchRoot(session, it, viewModel.graph.network::currentlyOnline)
        return
    }

    when (val state = session.state) {
        SessionStore.State.Restoring -> LaunchPlaceholder()
        SessionStore.State.SignedOut -> SignedOutRoot(session, viewModel.graph.network::currentlyOnline)
        is SessionStore.State.AwaitingEmailVerification -> AwaitingVerificationRoot(session, state.email)
        SessionStore.State.SignedIn -> {
            val model = remember(session.client) { viewModel.signedInModel(session.client) }
            model.requestNotificationPermission = requestNotificationPermission
            ProvideClock(viewModel.graph.settings.clockFormat) { SignedInShell(model, viewModel) }
        }
    }
}

@Composable
private fun LaunchPlaceholder() {
    Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
        Box(contentAlignment = Alignment.Center) {
            Text("TimeHex", style = MaterialTheme.typography.displaySmall, color = TimeHexTheme.colors.highlighted)
        }
    }
}

private val Tab.icon: ImageVector
    get() = when (this) {
        Tab.Track -> Icons.Default.PlayCircle
        Tab.Goals -> Icons.Default.TrackChanges
        Tab.History -> Icons.Default.CalendarMonth
        Tab.Settings -> Icons.Default.Settings
    }

/** The signed-in tab shell, as iOS's `AppShell`. */
@Composable
private fun SignedInShell(model: SignedInModel, viewModel: MainViewModel) {
    val nav = model.navigator
    val graph = model.graph
    val session = model.session
    val holder = rememberSaveableStateHolder()
    val visibleHistoryRevision = if (nav.tab == Tab.History) model.tracking.changeCount else null
    // The resume effect below is registered once, so it reads this rather than a stale capture.
    val currentHistoryRevision by rememberUpdatedState(visibleHistoryRevision)

    BackHandler(enabled = nav.canPop) { nav.pop() }

    // History re-reads when the app returns or the network does, but only while it shows.
    var hasResumed by remember { mutableStateOf(false) }
    LifecycleResumeEffect(Unit) {
        if (hasResumed) model.launch { model.history.refreshIfVisible(currentHistoryRevision) }
        hasResumed = true
        onPauseOrDispose { }
    }
    val reconnects = model.network.reconnectCount
    var seenReconnects by remember { mutableIntStateOf(reconnects) }
    LaunchedEffect(reconnects) {
        if (reconnects == seenReconnects) return@LaunchedEffect
        seenReconnects = reconnects
        model.history.refreshIfVisible(visibleHistoryRevision)
    }

    // A bucket, tag or goal change elsewhere invalidates what the cached tabs show.
    val catalog = graph.catalogRevision.value
    var seenCatalog by remember { mutableIntStateOf(catalog) }
    LaunchedEffect(catalog) {
        if (catalog == seenCatalog) return@LaunchedEffect
        seenCatalog = catalog
        model.launch {
            model.tracking.load()
            model.goalProgress.load()
            // Read now, not when the change landed: History may have been opened since.
            model.history.refreshIfVisible(currentHistoryRevision)
            model.goals.load()
        }
    }

    // So do the two settings that decide which day an entry counts toward,
    // changed here or on the website.
    val zone = model.timeZones.zone
    var seenZone by remember { mutableStateOf(zone) }
    LaunchedEffect(zone) {
        if (zone == seenZone) return@LaunchedEffect
        seenZone = zone
        graph.catalogRevision.bump()
    }
    val ownership = model.settings.entryFillType
    var seenOwnership by remember { mutableStateOf(ownership) }
    LaunchedEffect(ownership) {
        if (ownership == seenOwnership) return@LaunchedEffect
        seenOwnership = ownership
        graph.catalogRevision.bump()
    }

    // Polls for flows started elsewhere: faster while one runs.
    val isRunning = model.tracking.flow.isRunning
    LaunchedEffect(Unit) { graph.refreshScheduler.ensureScheduled() }
    LaunchedEffect(isRunning, model.tracking.hasLoaded) {
        if (model.tracking.hasLoaded) graph.refreshScheduler.schedule(isRunning)
    }

    val pending = viewModel.pendingLink
    LaunchedEffect(pending) {
        val link = pending as? PendingLink.Track ?: return@LaunchedEffect
        viewModel.pendingLink = null
        nav.show(Tab.Track)
        if (link.pickBucket && !nav.isShowingForm) {
            (nav.stack(Tab.Track).first() as? TrackScreen)?.pickBucket(nav, "Start tracking")
        }
    }

    Scaffold(
        bottomBar = {
            if (!nav.isShowingForm) {
                val scale = LocalDensity.current.fontScale
                NavigationBar {
                    Tab.entries.forEach { tab ->
                        NavigationBarItem(
                            selected = nav.tab == tab,
                            onClick = { nav.select(tab) },
                            icon = { Icon(tab.icon, contentDescription = null) },
                            // One line at every text size: four labels have no room to grow further.
                            label = {
                                Text(tab.label, maxLines = 1, softWrap = false, fontSize = (12 * scale.coerceAtMost(1.4f) / scale).sp)
                            },
                        )
                    }
                }
            }
        },
        contentWindowInsets = WindowInsets(0),
    ) { padding ->
        Box(Modifier.fillMaxSize().padding(padding).consumeWindowInsets(padding)) {
            val screen = nav.current
            holder.SaveableStateProvider(screen.key) { screen.Content(nav) }
        }
    }

    TimezoneMismatchPrompt(model)

    val feedback = session.verificationError ?: session.verificationNotice
    if (!model.isVerificationScreenVisible && feedback != null) {
        AlertDialog(
            onDismissRequest = session::clearVerificationFeedback,
            title = { Text("Email verification") },
            text = { Text(feedback) },
            confirmButton = { TextButton(onClick = session::clearVerificationFeedback) { Text("OK") } },
        )
    }
}

/** Offers to move the account to the device's zone when they differ, once per device zone. */
@Composable
private fun TimezoneMismatchPrompt(model: SignedInModel) {
    val store = model.timeZones
    val scope = LocalAppScope.current
    var updateFailed by remember { mutableStateOf(false) }
    if (store.isPromptingForMismatch) {
        AlertDialog(
            onDismissRequest = store::closePrompt,
            title = { Text("Update your timezone?") },
            text = {
                Text(
                    "This device's timezone is ${store.deviceTimeZoneName}, but your saved timezone is " +
                        "${store.accountTimeZoneName ?: "not set"}. Update your saved timezone to ${store.deviceTimeZoneName}?",
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    store.closePrompt()
                    scope.launch { updateFailed = !store.adoptDeviceTimeZone(model.client) }
                }) { Text("Update timezone") }
            },
            dismissButton = { TextButton(onClick = store::dismissMismatch) { Text("Keep current") } },
        )
    }
    if (updateFailed) {
        AlertDialog(
            onDismissRequest = { updateFailed = false },
            title = { Text("Couldn't update timezone") },
            text = { Text("Your saved timezone is unchanged. Please try again.") },
            confirmButton = { TextButton(onClick = { updateFailed = false }) { Text("OK") } },
        )
    }
}
