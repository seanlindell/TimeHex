package net.timehex.app.ui.reporting

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Tune
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleResumeEffect
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import net.timehex.app.model.GoalProgress
import net.timehex.app.ui.SignedInModel
import net.timehex.app.ui.components.DayCompletionRing
import net.timehex.app.ui.components.EmptyState
import net.timehex.app.ui.components.GoalStatusCard
import net.timehex.app.ui.components.StatusBanner
import net.timehex.app.ui.components.dateFormatter
import net.timehex.app.ui.manage.GoalEditorScreen
import net.timehex.app.ui.manage.GoalManagementScreen
import net.timehex.app.ui.manage.GoalOverrideEditorScreen
import net.timehex.app.ui.nav.Navigator
import net.timehex.app.ui.nav.Screen
import java.time.Instant

/** Today's goals: the overall ring and a card per goal. */
class GoalsScreen(private val model: SignedInModel) : Screen() {
    @OptIn(ExperimentalMaterial3Api::class)
    @Composable
    override fun Content(nav: Navigator) {
        val store = model.goalProgress
        val scope = rememberCoroutineScope()
        var refreshing by remember { mutableStateOf(false) }
        LifecycleResumeEffect(Unit) {
            scope.launch { store.load() }
            onPauseOrDispose { }
        }
        val reconnects = model.network.reconnectCount
        LaunchedEffect(reconnects) { if (reconnects > 0) store.load() }
        // Reload at each account midnight and on a zone change while shown, as Track does,
        // so the progress and "today's override" are about the same day.
        val boundary = model.boundary
        var shownZone by remember { mutableStateOf(boundary.zone) }
        LaunchedEffect(boundary.zone) {
            if (boundary.zone != shownZone) {
                shownZone = boundary.zone
                store.load()
            }
            var day = boundary.startOfDay(Instant.now())
            while (true) {
                val now = Instant.now()
                delay((boundary.startOfNextDay(now).toEpochMilli() - now.toEpochMilli()).coerceAtLeast(1000))
                val today = boundary.startOfDay(Instant.now())
                if (today != day) {
                    day = today
                    store.load()
                }
            }
        }

        Scaffold(
            topBar = {
                TopAppBar(title = { Text("Goals") }, actions = {
                    IconButton(onClick = { nav.push(GoalManagementScreen(model)) }) {
                        Icon(Icons.Default.Tune, contentDescription = "Manage goals")
                    }
                })
            },
        ) { padding ->
            PullToRefreshBox(
                isRefreshing = refreshing,
                onRefresh = {
                    scope.launch {
                        refreshing = true
                        store.load()
                        refreshing = false
                    }
                },
                modifier = Modifier.fillMaxSize().padding(padding),
            ) {
                LazyVerticalGrid(
                    columns = GridCells.Adaptive(150.dp),
                    contentPadding = PaddingValues(16.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                    modifier = Modifier.fillMaxSize(),
                ) {
                    item(span = { GridItemSpan(maxLineSpan) }) {
                        StatusBanner(store.isOffline, store.hasLoaded, store.loadError) { scope.launch { store.load() } }
                    }
                    val percentage = store.dayPercentage
                    if (store.goals.isNotEmpty() && percentage != null) {
                        item(span = { GridItemSpan(maxLineSpan) }) {
                            Box(Modifier.fillMaxWidth().padding(top = 8.dp), contentAlignment = Alignment.Center) {
                                DayCompletionRing(percentage, caption = "Goal Progress")
                            }
                        }
                    }
                    if (store.goals.isEmpty()) {
                        item(span = { GridItemSpan(maxLineSpan) }) {
                            if (store.hasLoaded) {
                                EmptyState(
                                    "No active goals",
                                    "A goal groups buckets and gives them a daily minimum or maximum. Add one to start measuring your days.",
                                ) { TextButton(onClick = { nav.push(GoalEditorScreen(model, null)) }) { Text("Add a goal") } }
                            } else if (store.loadError == null) {
                                Box(Modifier.fillMaxWidth().padding(top = 60.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
                            }
                        }
                    } else {
                        item(span = { GridItemSpan(maxLineSpan) }) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text(dateFormatter(model.boundary).format(Instant.now()), style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
                                Text(
                                    "${store.metCount} of ${store.goals.size} met",
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                        }
                        items(store.goals, key = { it.goalId }) { goal -> GoalCard(goal, nav) }
                    }
                }
            }
        }
    }

    /** Tap edits the goal; long-press offers today's override, as iOS's context menu does. */
    @OptIn(ExperimentalFoundationApi::class)
    @Composable
    private fun GoalCard(goal: GoalProgress, nav: Navigator) {
        var menu by remember { mutableStateOf(false) }
        val overrideLabel = if (goal.overrideId == null) "Override today" else "Edit today's override"
        val openOverride = {
            nav.push(GoalOverrideEditorScreen(model, goal.goalId, model.boundary.dayKey(Instant.now()), goal.overrideId))
        }
        Box {
            GoalStatusCard(
                goal.code, goal.name, goal.color, goal.status, goal.formattedDuration, goal.fractionOfMinimum,
                goal.min, goal.max, goal.asteriskReason,
                modifier = Modifier
                    .combinedClickable(
                        onClickLabel = "Edit goal",
                        onLongClickLabel = "More actions",
                        onLongClick = { menu = true },
                        onClick = { nav.push(GoalEditorScreen(model, goal.goalId)) },
                    )
                    .semantics {
                        customActions = listOf(
                            CustomAccessibilityAction(overrideLabel) {
                                openOverride()
                                true
                            },
                        )
                    },
            )
            DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                DropdownMenuItem(text = { Text("Edit goal") }, onClick = {
                    menu = false
                    nav.push(GoalEditorScreen(model, goal.goalId))
                })
                DropdownMenuItem(text = { Text(overrideLabel) }, onClick = {
                    menu = false
                    openOverride()
                })
            }
        }
    }
}
