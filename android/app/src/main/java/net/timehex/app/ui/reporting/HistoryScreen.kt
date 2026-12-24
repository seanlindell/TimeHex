package net.timehex.app.ui.reporting

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import net.timehex.app.format.CompletionGradient
import net.timehex.app.ui.SignedInModel
import net.timehex.app.ui.components.StatusBanner
import net.timehex.app.ui.nav.Navigator
import net.timehex.app.ui.nav.Screen
import net.timehex.app.ui.theme.TimeHexType
import java.time.format.DateTimeFormatter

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
                Column(
                    Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp).padding(bottom = 24.dp),
                    verticalArrangement = Arrangement.spacedBy(16.dp),
                ) {
                    StatusBanner(store.isOffline, store.hasLoaded, store.loadError) { scope.launch { store.load() } }
                    MonthHeader(
                        title = store.month.format(DateTimeFormatter.ofPattern("LLLL yyyy", LocalConfiguration.current.locales[0])),
                        onPrevious = { scope.launch { store.showMonth(-1) } },
                        onNext = { scope.launch { store.showMonth(1) } },
                    )
                    AverageLine(store.averagePercentage, store.isLoading)
                    CalendarMonthGrid(
                        days = store.gridDays,
                        month = store.month,
                        boundary = store.dayBoundary,
                        record = store::record,
                        isLoading = store.isLoading,
                        onSelect = { day -> nav.push(DayDetailScreen(model, store.dayBoundary.dayKey(day), steppable = true)) },
                    )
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
    private fun MonthHeader(title: String, onPrevious: () -> Unit, onNext: () -> Unit) {
        Row(Modifier.fillMaxWidth().padding(top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onPrevious) {
                Icon(Icons.AutoMirrored.Filled.KeyboardArrowLeft, contentDescription = "Previous month")
            }
            Text(
                title,
                style = MaterialTheme.typography.titleLarge,
                fontWeight = FontWeight.SemiBold,
                modifier = Modifier.weight(1f).semantics { heading() },
                textAlign = androidx.compose.ui.text.style.TextAlign.Center,
            )
            IconButton(onClick = onNext) {
                Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = "Next month")
            }
        }
    }

    @Composable
    private fun AverageLine(average: Double?, isLoading: Boolean) {
        Box(Modifier.fillMaxWidth().height(24.dp), contentAlignment = Alignment.Center) {
            if (average != null) {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text("Average completion", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Text(
                        CompletionGradient.text(average),
                        style = TimeHexType.duration,
                        fontWeight = FontWeight.Bold,
                        color = Color(CompletionGradient.argb(average)),
                    )
                }
            } else if (isLoading) {
                CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
            }
        }
    }

    /** Collapsed by default: it's a second full-month scan the user may never ask for. */
    @Composable
    private fun HeatmapSection(expanded: Boolean, onToggle: () -> Unit, content: @Composable () -> Unit) {
        Column(Modifier.padding(top = 8.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(
                Modifier
                    .fillMaxWidth()
                    .clickable(onClick = onToggle)
                    .padding(vertical = 8.dp)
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
            AnimatedVisibility(expanded) { content() }
        }
    }
}
