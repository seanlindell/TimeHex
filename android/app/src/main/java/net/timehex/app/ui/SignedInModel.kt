package net.timehex.app.ui

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import net.timehex.app.AppGraph
import net.timehex.app.api.ApiClient
import net.timehex.app.manage.BucketManagementStore
import net.timehex.app.manage.GoalManagementStore
import net.timehex.app.manage.TagManagementStore
import net.timehex.app.reporting.GoalProgressStore
import net.timehex.app.reporting.HistoryStore
import net.timehex.app.time.DayBoundary
import net.timehex.app.tracking.TrackingStore
import net.timehex.app.ui.nav.Navigator
import net.timehex.app.ui.nav.Tab
import net.timehex.app.ui.reporting.GoalsScreen
import net.timehex.app.ui.reporting.HistoryScreen
import net.timehex.app.ui.settings.SettingsScreen
import net.timehex.app.ui.track.TrackScreen

/**
 * Everything one signed-in session's screens share: the stores, built on that
 * session's client, and the tab navigator. Rebuilt when the client changes
 * (a server switch), so no store can outlive the server it reads.
 *
 * `scope` outlives any one screen: an action started from a form keeps
 * running after the form closes, as an iOS `Task` does.
 */
class SignedInModel(val graph: AppGraph, val client: ApiClient, val scope: CoroutineScope) {
    val tracking = TrackingStore(client, graph.network, graph.recents, graph.sync)
    val goalProgress = GoalProgressStore(client, graph.network, graph.sync)
    val history = HistoryStore(client, graph.network, graph.timeZones.zone)
    val buckets = BucketManagementStore(client, graph.network, graph.catalogRevision)
    val tags = TagManagementStore(client, graph.network, graph.catalogRevision)
    val goals = GoalManagementStore(client, graph.network, graph.catalogRevision)

    val session get() = graph.session
    val timeZones get() = graph.timeZones
    val settings get() = graph.settings
    val network get() = graph.network

    /** The day math every screen uses: the account's zone, never the device's. */
    val boundary: DayBoundary get() = graph.timeZones.dayBoundary

    /** True while Settings' verification screen shows, which reports its own outcome. */
    var isVerificationScreenVisible by mutableStateOf(false)

    /** Set by the activity: asks for notification permission the first time a flow starts. */
    var requestNotificationPermission: () -> Unit = {}

    val navigator = Navigator { tab ->
        when (tab) {
            Tab.Track -> TrackScreen(this)
            Tab.Goals -> GoalsScreen(this)
            Tab.History -> HistoryScreen(this)
            Tab.Settings -> SettingsScreen(this)
        }
    }

    fun launch(block: suspend CoroutineScope.() -> Unit): Job = scope.launch(block = block)
}
