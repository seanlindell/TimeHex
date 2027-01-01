package net.timehex.app.ui.track

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.outlined.PieChart
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleResumeEffect
import java.time.Instant
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import net.timehex.app.api.deleteEntry
import net.timehex.app.api.startFlow
import net.timehex.app.api.stopFlow
import net.timehex.app.format.DurationFormatter
import net.timehex.app.model.Entry
import net.timehex.app.time.DayBoundary
import net.timehex.app.tracking.EntryDraft
import net.timehex.app.ui.SignedInModel
import net.timehex.app.ui.components.ConfirmDialog
import net.timehex.app.ui.components.DayBand
import net.timehex.app.ui.components.DayBandBlock
import net.timehex.app.ui.components.EntryRow
import net.timehex.app.ui.components.ErrorDialog
import net.timehex.app.ui.components.Panel
import net.timehex.app.ui.components.RowDivider
import net.timehex.app.ui.components.SectionHeading
import net.timehex.app.ui.components.StatusBanner
import net.timehex.app.ui.components.rememberNow
import net.timehex.app.ui.nav.Navigator
import net.timehex.app.ui.nav.Screen
import net.timehex.app.ui.reporting.DayDetailScreen
import net.timehex.app.ui.theme.TimeHexTheme

/** The running flow and today's entries. */
class TrackScreen(private val model: SignedInModel) : Screen() {
    private var pendingDeletion by mutableStateOf<Entry?>(null)

    /** Starting or switching from anywhere: the picker, then the flow. */
    fun pickBucket(nav: Navigator, title: String) {
        val store = model.tracking
        nav.push(
            BucketPickerScreen(model, title, store.flow.timeBucketId, isForm = true) { bucketId ->
                model.requestNotificationPermission()
                model.launch { store.startFlow(bucketId) }
            },
        )
    }

    @OptIn(ExperimentalMaterial3Api::class)
    @Composable
    override fun Content(nav: Navigator) {
        val store = model.tracking
        val boundary = model.boundary
        val canEdit = !store.isOffline && !store.isMutating
        val scope = rememberCoroutineScope()
        var refreshing by remember { mutableStateOf(false) }

        // Day rollover in the account's zone: reload at each midnight while shown.
        LaunchedEffect(boundary.zone) {
            var day = boundary.startOfDay(Instant.now())
            store.loadDay(day)
            while (true) {
                val now = Instant.now()
                val today = boundary.startOfDay(now)
                if (today != day) {
                    day = today
                    store.loadDay(day)
                    continue
                }
                delay((boundary.startOfNextDay(now).toEpochMilli() - now.toEpochMilli()).coerceAtLeast(1000))
            }
        }
        var resumed by remember { mutableStateOf(false) }
        // Registered once, so it reads the zone the day loop above is using, not the first one.
        val currentBoundary by rememberUpdatedState(boundary)
        LifecycleResumeEffect(Unit) {
            // The first resume is the initial load above; later ones are a return to the app.
            if (resumed) scope.launch { store.loadDay(currentBoundary.startOfDay(Instant.now())) }
            resumed = true
            onPauseOrDispose { }
        }
        val reconnects = model.network.reconnectCount
        LaunchedEffect(reconnects) { if (reconnects > 0) store.load() }
        // A flow started on the web, by a widget, a shortcut or an automation app still
        // needs the notification permission; asks once, like the in-app Start.
        val isRunning = store.flow.isRunning
        LaunchedEffect(isRunning) { if (isRunning) model.requestNotificationPermission() }

        Scaffold(
            topBar = {
                TopAppBar(
                    title = { Text("Track") },
                    navigationIcon = {
                        IconButton(onClick = { nav.push(DayDetailScreen(model, boundary.dayKey(Instant.now()))) }) {
                            Icon(Icons.Outlined.PieChart, contentDescription = "Day summary")
                        }
                    },
                    actions = {
                        if (store.isMutating) {
                            CircularProgressIndicator(Modifier.padding(end = 16.dp).size(24.dp), strokeWidth = 2.dp)
                        } else {
                            IconButton(
                                onClick = { nav.push(EntryEditorScreen(model, EntryDraft.newEntry(store.lastEntryEnd), null)) },
                                enabled = canEdit && store.buckets.isNotEmpty(),
                            ) { Icon(Icons.Default.Add, contentDescription = "Add Entry") }
                        }
                    },
                )
            },
        ) { padding ->
            PullToRefreshBox(
                isRefreshing = refreshing,
                onRefresh = {
                    scope.launch {
                        refreshing = true
                        // Today's entries follow the account's day ownership, so the running
                        // timer has to be counted under the same, current one.
                        val settings = launch { model.settings.refresh(model.client) }
                        store.load()
                        settings.join()
                        refreshing = false
                    }
                },
                modifier = Modifier.fillMaxSize().padding(padding),
            ) {
                LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp)) {
                    item {
                        StatusBanner(store.isOffline, store.hasLoaded, store.loadError) { scope.launch { store.refresh() } }
                    }
                    item {
                        val shown = store.flow
                        CurrentFlowCard(
                            flow = shown,
                            tags = store.flowTags,
                            boundary = boundary,
                            quickStartBuckets = store.orderedBuckets.take(4),
                            canEdit = canEdit,
                            onStart = { pickBucket(nav, "Start tracking") },
                            onQuickStart = { bucketId ->
                                model.requestNotificationPermission()
                                model.launch { store.startFlow(bucketId) }
                            },
                            onSwitch = { pickBucket(nav, "Switch bucket") },
                            onAdjust = { nav.push(AdjustFlowScreen(model, shown)) },
                            onSplit = { nav.push(SplitFlowScreen(model, shown)) },
                            onStop = { model.launch { store.stopFlow() } },
                            onEditTags = {
                                nav.push(
                                    TagPickerScreen(
                                        model,
                                        shown.tags,
                                        onSave = { ids, baseline -> model.launch { store.setFlowTags(ids, shown.copy(tags = baseline)) } },
                                    ),
                                )
                            },
                        )
                    }
                    item {
                        TodaySection(boundary, canEdit, nav)
                    }
                }
            }
        }

        ErrorDialog("Couldn't do that", store.actionError) { store.actionError = null }
        pendingDeletion?.let { entry ->
            ConfirmDialog(
                "Delete this entry?",
                "The time it recorded is removed from today's totals and your goals.",
                "Delete",
                onConfirm = {
                    model.launch {
                        val result = store.deleteEntry(entry.id)
                        if (!result.success) store.actionError = result.message
                    }
                },
                onDismiss = { pendingDeletion = null },
            )
        }
    }

    /** The day as a band, then the entries it is made of. */
    @Composable
    private fun TodaySection(boundary: DayBoundary, canEdit: Boolean, nav: Navigator) {
        val store = model.tracking
        val now = store.clamped(rememberNow(60_000))
        val running = DayBandBlock.of(store.flow, boundary.startOfDay(now), now, model.settings.entryFillType)
        Column(Modifier.padding(top = 16.dp)) {
            SectionHeading("Today") {
                Text(
                    DurationFormatter.compact(store.trackedToday(now, boundary, model.settings.entryFillType)),
                    style = MaterialTheme.typography.titleMedium,
                    color = TimeHexTheme.colors.highlighted,
                )
            }
            // After a failed first load the banner says why; an empty day here would say something else.
            if (store.entries.isEmpty() && !store.hasLoaded && store.loadError != null) return@Column
            Panel {
                if (store.entries.isNotEmpty() || (store.hasLoaded && running != null)) {
                    DayBand(store.entries.map(DayBandBlock::of) + listOfNotNull(running), now, boundary, now)
                    store.entries.forEachIndexed { index, entry ->
                        if (index > 0) RowDivider()
                        // Keyed by id, so an open menu stays with its entry when a reload changes the list.
                        key(entry.id) { EntryListRow(entry, boundary, canEdit, nav) }
                    }
                } else {
                    Text(
                        if (store.hasLoaded) "Nothing tracked yet today." else "Loading today…",
                        style = MaterialTheme.typography.bodyMedium,
                        color = TimeHexTheme.colors.muted,
                    )
                }
            }
        }
    }

    @Composable
    private fun EntryListRow(entry: Entry, boundary: DayBoundary, canEdit: Boolean, nav: Navigator) {
        var menu by remember { mutableStateOf(false) }
        Box(
            Modifier.fillMaxWidth().then(
                if (canEdit) {
                    Modifier.clickable { nav.push(EntryEditorScreen(model, EntryDraft.of(entry), entry)) }
                } else {
                    Modifier
                },
            ),
        ) {
            EntryRow(entry, boundary) {
                Box {
                    IconButton(onClick = { menu = true }, enabled = canEdit) {
                        Icon(Icons.Default.MoreVert, contentDescription = "Entry actions")
                    }
                    DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                        DropdownMenuItem(text = { Text("Split…") }, onClick = {
                            menu = false
                            nav.push(SplitEntryScreen(model, entry))
                        })
                        DropdownMenuItem(text = { Text("Delete") }, onClick = {
                            menu = false
                            pendingDeletion = entry
                        })
                    }
                }
            }
        }
    }
}
