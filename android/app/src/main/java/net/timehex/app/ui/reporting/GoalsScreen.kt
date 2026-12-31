package net.timehex.app.ui.reporting

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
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
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.LifecycleResumeEffect
import java.time.Instant
import java.time.format.FormatStyle
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import net.timehex.app.format.CompletionGradient
import net.timehex.app.model.GoalProgress
import net.timehex.app.ui.SignedInModel
import net.timehex.app.ui.components.EmptyState
import net.timehex.app.ui.components.GoalRow
import net.timehex.app.ui.components.HexScore
import net.timehex.app.ui.components.Panel
import net.timehex.app.ui.components.RowDivider
import net.timehex.app.ui.components.STACKING_FONT_SCALE
import net.timehex.app.ui.components.StatusBanner
import net.timehex.app.ui.components.dateFormatter
import net.timehex.app.ui.components.scoreText
import net.timehex.app.ui.manage.GoalEditorScreen
import net.timehex.app.ui.manage.GoalManagementScreen
import net.timehex.app.ui.manage.GoalOverrideEditorScreen
import net.timehex.app.ui.nav.Navigator
import net.timehex.app.ui.nav.Screen
import net.timehex.app.ui.theme.TimeHexTheme

/** Today's goals: the day's score, date, and goal rows together in one panel. */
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
                Column(
                    Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(16.dp),
                ) {
                    StatusBanner(store.isOffline, store.hasLoaded, store.loadError) { scope.launch { store.load() } }
                    if (store.goals.isEmpty()) {
                        if (store.hasLoaded) {
                            EmptyState(
                                "No active goals",
                                "A goal groups buckets and gives them a daily minimum or maximum. Add one to start measuring your days.",
                            ) { TextButton(onClick = { nav.push(GoalEditorScreen(model, null)) }) { Text("Add a goal") } }
                        } else if (store.loadError == null) {
                            Box(Modifier.fillMaxWidth().padding(top = 60.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
                        }
                        return@Column
                    }
                    val todayText = dateFormatter(model.boundary, FormatStyle.MEDIUM).format(Instant.now())
                    Panel(contentPadding = PaddingValues(vertical = 4.dp)) {
                        store.dayPercentage?.let { percentage ->
                            GoalsScoreHeader(
                                percentage = percentage,
                                date = todayText,
                                metCount = store.metCount,
                                goalCount = store.goals.size,
                                modifier = Modifier.padding(horizontal = 16.dp, vertical = 14.dp),
                            )
                            RowDivider(Modifier.padding(horizontal = 16.dp))
                        }
                        store.goals.forEachIndexed { index, goal ->
                            if (index > 0) RowDivider(Modifier.padding(horizontal = 16.dp))
                            key(goal.goalId) { GoalListRow(goal, nav) }
                        }
                    }
                    Text(
                        "Tap a goal to edit it. Touch and hold to change it for today only.",
                        style = MaterialTheme.typography.bodySmall,
                        color = TimeHexTheme.colors.muted,
                        modifier = Modifier.padding(horizontal = 4.dp),
                    )
                }
            }
        }
    }

    /** Tap edits the goal; long-press offers today's override, as iOS's context menu does. */
    @OptIn(ExperimentalFoundationApi::class)
    @Composable
    private fun GoalListRow(goal: GoalProgress, nav: Navigator) {
        var menu by remember { mutableStateOf(false) }
        val overrideLabel = if (goal.overrideId == null) "Override today" else "Edit today's override"
        val openOverride = {
            nav.push(GoalOverrideEditorScreen(model, goal.goalId, model.boundary.dayKey(Instant.now()), goal.overrideId))
        }
        Box {
            GoalRow(
                goal,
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
                    }
                    .padding(horizontal = 16.dp),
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

@Composable
private fun GoalsScoreHeader(
    percentage: Double,
    date: String,
    metCount: Int,
    goalCount: Int,
    modifier: Modifier = Modifier,
) {
    val colors = TimeHexTheme.colors
    val scale = LocalDensity.current.fontScale
    val width = 104.dp * scale.coerceIn(1f, 1.45f)
    val spoken = "Goal completion ${CompletionGradient.text(percentage)}, $date, $metCount of $goalCount goals met"
    val number: @Composable () -> Unit = {
        HexScore(percentage, width, width * 0.08f) {
            Text(
                scoreText(percentage),
                fontSize = (width.value * 0.235f / scale).sp,
                fontWeight = FontWeight.ExtraBold,
                letterSpacing = (-1).sp,
                color = colors.highlighted,
                maxLines = 1,
            )
        }
    }
    val words: @Composable () -> Unit = {
        Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text("Goal progress", style = MaterialTheme.typography.titleMedium, color = colors.highlighted)
            Text(date, style = MaterialTheme.typography.bodySmall, color = colors.muted)
            Text("$metCount of $goalCount goals met", style = MaterialTheme.typography.bodyMedium, color = colors.text)
        }
    }
    val described = modifier.fillMaxWidth().clearAndSetSemantics { contentDescription = spoken }
    if (scale >= STACKING_FONT_SCALE) {
        Column(described, verticalArrangement = Arrangement.spacedBy(12.dp)) {
            number()
            words()
        }
    } else {
        Row(described, horizontalArrangement = Arrangement.spacedBy(18.dp), verticalAlignment = Alignment.CenterVertically) {
            number()
            words()
        }
    }
}
