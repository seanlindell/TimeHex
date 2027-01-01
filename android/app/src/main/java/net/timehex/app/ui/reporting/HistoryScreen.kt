package net.timehex.app.ui.reporting

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.clickable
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
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material3.CircularProgressIndicator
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
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import java.time.format.DateTimeFormatter
import kotlinx.coroutines.launch
import net.timehex.app.ui.SignedInModel
import net.timehex.app.ui.components.Panel
import net.timehex.app.ui.components.StatusBanner
import net.timehex.app.ui.components.scoreText
import net.timehex.app.ui.nav.Navigator
import net.timehex.app.ui.nav.Screen
import net.timehex.app.ui.theme.TimeHexTheme

/** A month at a time, coloured by goal completion; each day opens its detail screen. */
class HistoryScreen(private val model: SignedInModel) : Screen() {
    @OptIn(ExperimentalMaterial3Api::class)
    @Composable
    override fun Content(nav: Navigator) {
        val store = model.history
        val scope = rememberCoroutineScope()
        var refreshing by remember { mutableStateOf(false) }
        var isShowingHeatmap by rememberSaveable { mutableStateOf(false) }
        val zone = model.timeZones.zone
        val revision = model.tracking.changeCount

        // The shell refreshes on resume, reconnect and catalog changes; this
        // covers showing the tab and the account zone changing under it.
        LaunchedEffect(revision, zone) { store.loadIfNeeded(revision, zone) }
        LaunchedEffect(isShowingHeatmap, store.month, store.zone) {
            if (isShowingHeatmap) store.loadHeatmap()
        }

        Scaffold(topBar = { TopAppBar(title = { Text("History") }) }) { padding ->
            PullToRefreshBox(
                isRefreshing = refreshing,
                onRefresh = {
                    scope.launch {
                        refreshing = true
                        store.reload()
                        refreshing = false
                    }
                },
                modifier = Modifier.fillMaxSize().padding(padding),
            ) {
                // Seven days of 48dp and the panel's own padding leave a 360dp phone 8dp on each side.
                val width = with(LocalDensity.current) { LocalWindowInfo.current.containerSize.width.toDp() }
                val side = if (width < 376.dp) 8.dp else 16.dp
                Column(
                    Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = side).padding(bottom = 24.dp),
                    verticalArrangement = Arrangement.spacedBy(16.dp),
                ) {
                    StatusBanner(store.isOffline, store.hasLoaded, store.loadError) { scope.launch { store.load() } }
                    // Little padding, so that each of the seven days is as wide a target as the phone allows.
                    Panel(contentPadding = PaddingValues(horizontal = 4.dp, vertical = 16.dp)) {
                        MonthHeader(
                            title = store.month.format(DateTimeFormatter.ofPattern("LLLL yyyy", LocalConfiguration.current.locales[0])),
                            average = store.averagePercentage,
                            isLoading = store.isLoading,
                            failed = store.loadError != null,
                            onPrevious = { scope.launch { store.showMonth(-1) } },
                            onNext = { scope.launch { store.showMonth(1) } },
                        )
                        CalendarMonthGrid(
                            days = store.gridDays,
                            month = store.month,
                            boundary = store.dayBoundary,
                            record = store::record,
                            isLoading = store.isLoading,
                            onSelect = { day -> nav.push(DayDetailScreen(model, store.dayBoundary.dayKey(day), steppable = true)) },
                        )
                    }
                    HeatmapSection(isShowingHeatmap, { isShowingHeatmap = !isShowingHeatmap }) {
                        val heatmap = store.heatmap
                        when {
                            heatmap != null -> HourlyHeatmapGrid(heatmap)
                            store.heatmapFailed -> TextButton(onClick = { scope.launch { store.loadHeatmap() } }) {
                                Text("Retry hourly activity")
                            }
                            else -> Box(Modifier.fillMaxWidth().padding(vertical = 20.dp), contentAlignment = Alignment.Center) {
                                CircularProgressIndicator()
                            }
                        }
                    }
                }
            }
        }
    }

    @Composable
    private fun MonthHeader(title: String, average: Double?, isLoading: Boolean, failed: Boolean, onPrevious: () -> Unit, onNext: () -> Unit) {
        Row(Modifier.fillMaxWidth().padding(start = 12.dp, bottom = 16.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(
                    title,
                    style = MaterialTheme.typography.titleLarge,
                    color = TimeHexTheme.colors.highlighted,
                    modifier = Modifier.semantics { heading() },
                )
                Text(
                    buildAnnotatedString {
                        when {
                            average != null -> {
                                withStyle(SpanStyle(TimeHexTheme.colors.highlighted, fontWeight = FontWeight.Bold)) { append(scoreText(average)) }
                                append(" average completion")
                            }
                            isLoading -> append("Loading…")
                            failed -> append("Couldn't load this month")
                            else -> append("No goal data this month")
                        }
                    },
                    style = MaterialTheme.typography.bodySmall,
                    color = TimeHexTheme.colors.muted,
                )
            }
            IconButton(onClick = onPrevious) {
                Icon(Icons.AutoMirrored.Filled.KeyboardArrowLeft, contentDescription = "Previous month")
            }
            IconButton(onClick = onNext) {
                Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = "Next month")
            }
        }
    }

    /** Collapsed by default: it's a second full-month scan the user may never ask for. */
    @Composable
    private fun HeatmapSection(expanded: Boolean, onToggle: () -> Unit, content: @Composable () -> Unit) {
        Panel(contentPadding = PaddingValues(0.dp)) {
            Row(
                Modifier
                    .fillMaxWidth()
                    .clickable(onClick = onToggle)
                    .padding(16.dp)
                    .semantics { stateDescription = if (expanded) "Expanded" else "Collapsed" },
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text("Hourly activity", style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f).semantics { heading() })
                Icon(
                    Icons.Default.KeyboardArrowDown,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.rotate(if (expanded) 0f else -90f),
                )
            }
            AnimatedVisibility(expanded) { Box(Modifier.padding(start = 16.dp, end = 16.dp, bottom = 16.dp)) { content() } }
        }
    }
}
