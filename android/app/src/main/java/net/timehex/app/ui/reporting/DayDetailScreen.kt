package net.timehex.app.ui.reporting

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import net.timehex.app.format.DurationFormatter
import net.timehex.app.model.GoalStatusValue
import net.timehex.app.reporting.DayDetailStore
import net.timehex.app.time.DayBoundary
import net.timehex.app.ui.SignedInModel
import net.timehex.app.ui.components.BucketBars
import net.timehex.app.ui.components.DayBand
import net.timehex.app.ui.components.DayBandBlock
import net.timehex.app.ui.components.EmptyState
import net.timehex.app.ui.components.EntryRow
import net.timehex.app.ui.components.FormSection
import net.timehex.app.ui.components.GoalRow
import net.timehex.app.ui.components.Panel
import net.timehex.app.ui.components.RowDivider
import net.timehex.app.ui.components.ScoreSummary
import net.timehex.app.ui.components.SectionHeading
import net.timehex.app.ui.components.StatusBanner
import net.timehex.app.ui.components.dateFormatter
import net.timehex.app.ui.components.rememberNow
import net.timehex.app.ui.components.zoneOrNull
import net.timehex.app.ui.manage.GoalOverrideEditorScreen
import net.timehex.app.ui.nav.Navigator
import net.timehex.app.ui.nav.Screen
import net.timehex.app.ui.nav.ScreenTopBar
import net.timehex.app.ui.theme.TimeHexTheme

/**
 * One day in full: goal completion, goal-by-goal outcomes, where the time
 * went, and every entry. Entries are read-only here; the one thing this screen
 * changes is a goal's window for the day it shows (an override), since
 * `composite/day` is the only report that carries an existing override's id.
 */
class DayDetailScreen(
    private val model: SignedInModel,
    val dayKey: String,
    private val steppable: Boolean = false,
) : Screen() {
    private val store = DayDetailStore(dayKey, model.client, model.network)

    @OptIn(ExperimentalMaterial3Api::class)
    @Composable
    override fun Content(nav: Navigator) {
        val scope = rememberCoroutineScope()
        var refreshing by remember { mutableStateOf(false) }
        val boundary = model.boundary
        val catalogRevision = model.goals.catalogRevision
        // An override rewrites this day's goal windows and percentage.
        LaunchedEffect(catalogRevision) { store.load() }

        val title = boundary.date(dayKey)?.let { dateFormatter(boundary).format(it) } ?: dayKey
        Scaffold(
            topBar = {
                ScreenTopBar(title, nav, this, actions = {
                    if (steppable) {
                        IconButton(onClick = { boundary.key(dayKey, -1)?.let { nav.replaceTop(DayDetailScreen(model, it, true)) } }) {
                            Icon(Icons.AutoMirrored.Filled.KeyboardArrowLeft, contentDescription = "Previous day")
                        }
                        IconButton(onClick = { boundary.key(dayKey, 1)?.let { nav.replaceTop(DayDetailScreen(model, it, true)) } }) {
                            Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = "Next day")
                        }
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
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    StatusBanner(store.isOffline, store.hasLoaded, store.loadError) { scope.launch { store.load() } }
                    if (store.isEmpty) {
                        EmptyState("Nothing tracked", "No entries and no active goals for this day.")
                        return@Column
                    }
                    val composite = store.composite
                    // An old day keeps the clock it was tracked by, also after the account moved.
                    val bandBoundary = zoneOrNull(store.entries.minByOrNull { it.ownedStart }?.ownedStartZone)?.let(::DayBoundary) ?: boundary
                    val day = bandBoundary.date(dayKey)
                    if (day != null && store.entries.isNotEmpty()) {
                        Panel { DayBand(store.entries.map(DayBandBlock::of), day, bandBoundary, rememberNow(60_000)) }
                    }
                    if (store.hasLoaded && composite.goalStatuses.isNotEmpty()) {
                        Column {
                            Panel(contentPadding = PaddingValues(vertical = 4.dp)) {
                                ScoreSummary(
                                    composite.dayPercentage,
                                    composite.goalStatuses.count { it.status == GoalStatusValue.Complete },
                                    composite.goalStatuses.size,
                                    Modifier.padding(16.dp),
                                    tracked = composite.trackedTotal,
                                )
                                composite.goalStatuses.forEach { goal ->
                                    RowDivider(Modifier.padding(horizontal = 16.dp))
                                    GoalRow(
                                        goal,
                                        Modifier
                                            .clickable(onClickLabel = "Override this day") {
                                                nav.push(GoalOverrideEditorScreen(model, goal.goalId, dayKey, goal.overrideId))
                                            }
                                            .padding(horizontal = 16.dp),
                                    )
                                }
                            }
                            Text(
                                "Tap a goal to change its minimum and maximum for this day only.",
                                style = MaterialTheme.typography.bodySmall,
                                color = TimeHexTheme.colors.muted,
                                modifier = Modifier.padding(horizontal = 4.dp, vertical = 8.dp),
                            )
                        }
                    }
                    val slices = composite.bucketTotals
                    if (slices.isNotEmpty()) {
                        Column {
                            SectionHeading("Buckets")
                            Panel { BucketBars(slices, composite.trackedTotal) }
                        }
                    }
                    FormSection(
                        title = "Entries",
                        trailingTitle = {
                            Text(
                                DurationFormatter.compact(composite.trackedTotal),
                                style = MaterialTheme.typography.titleMedium,
                                color = TimeHexTheme.colors.highlighted,
                            )
                        },
                    ) {
                        if (store.entries.isEmpty() && (store.hasLoaded || store.loadError == null)) {
                            Text(
                                if (store.hasLoaded) "No entries this day." else "Loading…",
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier.padding(vertical = 8.dp),
                            )
                        } else {
                            store.entries.forEachIndexed { index, entry ->
                                if (index > 0) RowDivider()
                                EntryRow(entry, boundary)
                            }
                        }
                    }
                }
            }
        }
    }
}
