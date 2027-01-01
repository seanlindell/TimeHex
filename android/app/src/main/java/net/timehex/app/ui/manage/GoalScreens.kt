package net.timehex.app.ui.manage

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Remove
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import java.text.NumberFormat
import java.time.Instant
import java.time.LocalDate
import kotlin.math.roundToLong
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import net.timehex.app.api.GoalOverrideInput
import net.timehex.app.api.goal
import net.timehex.app.format.HexColor
import net.timehex.app.manage.GoalDraft
import net.timehex.app.manage.GoalShape
import net.timehex.app.model.Bucket
import net.timehex.app.model.Goal
import net.timehex.app.ui.SignedInModel
import net.timehex.app.ui.components.BucketChip
import net.timehex.app.ui.components.BucketTile
import net.timehex.app.ui.components.CatalogRow
import net.timehex.app.ui.components.ChipColumn
import net.timehex.app.ui.components.ChipSize
import net.timehex.app.ui.components.DateField
import net.timehex.app.ui.components.DeleteButton
import net.timehex.app.ui.components.DurationField
import net.timehex.app.ui.components.EmptyState
import net.timehex.app.ui.components.ErrorDialog
import net.timehex.app.ui.components.FooterText
import net.timehex.app.ui.components.FormScaffold
import net.timehex.app.ui.components.FormSection
import net.timehex.app.ui.components.IdentityFields
import net.timehex.app.ui.components.LabeledValue
import net.timehex.app.ui.components.LoadErrorBanner
import net.timehex.app.ui.components.NavigationRow
import net.timehex.app.ui.components.RowDivider
import net.timehex.app.ui.components.SwitchRow
import net.timehex.app.ui.components.TileGrid
import net.timehex.app.ui.nav.Navigator
import net.timehex.app.ui.nav.Screen
import net.timehex.app.ui.nav.ScreenTopBar

/** "150%": a goal's weight as iOS shows it, up to two decimals. */
internal fun weightText(weight: Double): String =
    NumberFormat.getPercentInstance().apply { maximumFractionDigits = 2 }.format(weight)

class GoalManagementScreen(private val model: SignedInModel) : Screen() {
    @Composable
    override fun Content(nav: Navigator) {
        val store = model.goals
        LaunchedEffect(Unit) { store.load() }
        ManagementScaffold("Goals", nav, this, store, "New goal", { nav.push(GoalEditorScreen(model, null)) }) {
            FormSection(
                contained = false,
                footer = { FooterText("A goal is a group of buckets with a daily minimum, maximum, or both. Its weight sets how much it counts.") },
            ) {
                if (store.goals.isEmpty() && (store.hasLoaded || store.loadError == null)) {
                    Text(
                        if (store.hasLoaded) "No goals yet. Add one to start measuring your days." else "Loading…",
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(vertical = 12.dp),
                    )
                } else {
                    TileGrid(store.goals) { goal, fill ->
                        // Keyed by id, so an open menu stays with its goal when a reload reorders the list.
                        key(goal.id) {
                            CatalogTile(
                                goal.code, goal.name, goal.color, store.canEdit, fill,
                                detail = "${weightText(goal.weight)} weight",
                                isFavorite = goal.favorite,
                                onClick = { nav.push(GoalEditorScreen(model, goal.id)) },
                            ) { RowMenu(goal.name, store.canEdit) { model.launch { store.delete(goal.id) } } }
                        }
                    }
                }
            }
        }
    }
}

/**
 * Creates or edits a goal. Saving replaces the goal (the server versions it),
 * so an edit made elsewhere can leave this screen pointing at a goal that's
 * gone; that's the load failure's copy.
 */
class GoalEditorScreen(private val model: SignedInModel, private val goalId: Int?) : Screen() {
    override val isForm = true
    private var draft by mutableStateOf<GoalDraft?>(null)
    private var loadFailed by mutableStateOf(false)

    private fun update(transform: (GoalDraft) -> GoalDraft) {
        draft = draft?.let(transform)
    }

    private suspend fun loadDraft() {
        if (draft != null) return
        if (goalId == null) {
            draft = GoalDraft(colorHex = HexColor.random())
            return
        }
        draft = try {
            model.goals.draft(goalId)
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            null
        }
        loadFailed = draft == null
    }

    @Composable
    override fun Content(nav: Navigator) {
        val store = model.goals
        LaunchedEffect(Unit) {
            launch { store.loadIfNeeded() }
            loadDraft()
        }
        val current = draft
        FormScaffold(
            if (goalId == null) "New goal" else "Edit goal",
            nav,
            this,
            "Save",
            confirmEnabled = current?.isValid == true && store.canEdit && store.hasLoaded,
            isBusy = store.isMutating,
            onConfirm = {
                val toSave = draft ?: return@FormScaffold
                model.launch {
                    val saved = if (goalId != null) store.update(goalId, toSave) else store.create(toSave)
                    if (saved) nav.dismiss(this@GoalEditorScreen)
                }
            },
        ) {
            when {
                current != null -> Form(current, nav)
                loadFailed -> EmptyState(
                    "Couldn't load this goal",
                    "It may have been changed on another device — saving a goal replaces it with a new one.",
                )
                else -> Box(Modifier.fillMaxWidth().padding(top = 60.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
            }
        }
        ErrorDialog("Couldn't do that", store.actionError) { store.actionError = null }
    }

    @Composable
    private fun Form(draft: GoalDraft, nav: Navigator) {
        val store = model.goals
        BucketTile(
            draft.code.trim().ifEmpty { "CODE" },
            draft.name.trim().ifEmpty { "Goal name" },
            draft.colorHex,
            Modifier.padding(top = 16.dp, bottom = 8.dp).heightIn(min = 104.dp).clearAndSetSemantics { contentDescription = "Preview" },
            detail = "${weightText(draft.weight)} weight",
            isFavorite = draft.favorite,
        )
        IdentityFields(
            "Goal name", draft.originalCode,
            draft.name, { value -> update { it.copy(name = value) } },
            draft.code, { value -> update { it.copy(code = value) } },
            draft.colorHex, { value -> update { it.copy(colorHex = value) } },
        )
        FormSection(footer = { FooterText("Weight decides how much this goal pulls on the day's overall percentage, relative to your other goals.") }) {
            WeightStepper(draft.weight) { value -> update { it.copy(weight = value) } }
            RowDivider()
            SwitchRow("Favorite", draft.favorite, { value -> update { it.copy(favorite = value) } })
        }
        store.loadError?.let { LoadErrorBanner(it) { model.launch { store.load() } } }
        if (store.hasLoaded) {
            FormSection(
                footer = if (draft.buckets.isEmpty()) {
                    { FooterText("A goal needs at least one bucket — that's the time it counts.", isError = true) }
                } else {
                    null
                },
            ) {
                NavigationRow("Buckets", onClick = { nav.push(GoalBucketPickerScreen(model, this@GoalEditorScreen)) }) {
                    BucketSummary(draft.buckets.mapNotNull(store::bucket))
                }
            }
        }
        val impossible = draft.impossibleRanges.firstOrNull()
        FormSection(
            title = "Daily limits",
            footer = impossible?.let { { FooterText("${it.timeType.label} has a minimum above its maximum, so it can never be met.", isError = true) } },
        ) {
            Text("Applies to", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 8.dp))
            Column(Modifier.selectableGroup()) {
                GoalShape.entries.forEach { shape ->
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .heightIn(min = 48.dp)
                            .selectable(selected = draft.shape == shape, role = Role.RadioButton) { update { it.apply(shape) } },
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        RadioButton(selected = draft.shape == shape, onClick = null)
                        Text(shape.label, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.padding(start = 12.dp))
                    }
                }
            }
        }
        draft.ranges.forEach { range ->
            FormSection(title = range.timeType.label) {
                DurationField("Minimum", range.minimum) { value -> update { it.updateRange(range.timeType) { r -> r.copy(minimum = value) } } }
                RowDivider()
                DurationField("Maximum", range.maximum) { value -> update { it.updateRange(range.timeType) { r -> r.copy(maximum = value) } } }
            }
        }
        if (goalId != null) {
            FormSection(
                footer = {
                    FooterText(
                        "An override replaces this goal's window for a single day. To change one you already made, " +
                            "open that day from History and tap its goal.",
                    )
                },
            ) {
                NavigationRow("Add a one-day override", onClick = {
                    nav.push(GoalOverrideEditorScreen(model, goalId, model.boundary.dayKey(Instant.now()), null))
                })
            }
            FormSection {
                DeleteButton(
                    "Delete Goal",
                    "Delete this goal?",
                    "It stops counting from now on. Days you have already recorded keep reporting against it.",
                    enabled = store.canEdit,
                ) {
                    model.launch { if (store.delete(goalId)) nav.dismiss(this@GoalEditorScreen) }
                }
            }
        }
    }

    /** iOS's stepper: 5% to 1,000% in 5% steps. */
    @Composable
    private fun WeightStepper(weight: Double, onChange: (Double) -> Unit) {
        fun step(by: Int) = onChange(((weight * 20).roundToLong() + by).coerceIn(1, 200) / 20.0)
        Row(
            // Merges the label and the value into one "Weight, 100%" node; the buttons keep their own.
            Modifier.fillMaxWidth().heightIn(min = 48.dp).semantics(mergeDescendants = true) {},
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text("Weight", style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
            Text(weightText(weight), style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
            IconButton(onClick = { step(-1) }, enabled = weight > 0.05 + 1e-9) { Icon(Icons.Default.Remove, contentDescription = "Decrease weight") }
            IconButton(onClick = { step(1) }, enabled = weight < 10 - 1e-9) { Icon(Icons.Default.Add, contentDescription = "Increase weight") }
        }
    }

    internal fun toggleBucket(id: Int) = update { draft ->
        val buckets = if (id in draft.buckets) draft.buckets - id else (draft.buckets + id).sorted()
        draft.copy(buckets = buckets)
    }

    internal val selectedBuckets: List<Int> get() = draft?.buckets.orEmpty()
    internal val originalBuckets: Set<Int> get() = draft?.originalBuckets.orEmpty()
}

@Composable
private fun BucketSummary(buckets: List<Bucket>) {
    when {
        buckets.isEmpty() -> Text("None", color = MaterialTheme.colorScheme.onSurfaceVariant)
        buckets.size <= 3 -> Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            buckets.forEach { BucketChip(it.code, it.color, size = ChipSize.Compact) }
        }
        else -> Text("${buckets.size} selected", color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

/**
 * The goal's buckets. A deleted bucket is listed only while the goal already
 * counts it: the server keeps such a link but refuses a new one.
 */
class GoalBucketPickerScreen(private val model: SignedInModel, private val editor: GoalEditorScreen) : Screen() {
    @Composable
    override fun Content(nav: Navigator) {
        val store = model.goals
        val keptDeleted = store.deletedBuckets.filter { it.id in editor.originalBuckets }
        Scaffold(topBar = { ScreenTopBar("Buckets", nav, this) }) { padding ->
            Column(
                Modifier.fillMaxSize().padding(padding).verticalScroll(rememberScrollState()).padding(horizontal = 16.dp),
            ) {
                Section("Buckets", store.activeBuckets)
                if (keptDeleted.isNotEmpty()) {
                    Section("Deleted buckets", keptDeleted, "Restore a deleted bucket from Settings to add it to another goal.")
                }
            }
        }
    }

    @Composable
    private fun Section(title: String, buckets: List<Bucket>, footer: String? = null) {
        FormSection(title = title, footer = footer?.let { { FooterText(it) } }) {
            buckets.forEachIndexed { index, bucket ->
                if (index > 0) RowDivider()
                val selected = bucket.id in editor.selectedBuckets
                CatalogRow(
                    chip = { ChipColumn(bucket.code, bucket.color) },
                    name = bucket.name,
                    onClick = null,
                    modifier = Modifier.toggleable(value = selected, role = Role.Checkbox) { editor.toggleBucket(bucket.id) },
                ) {
                    if (selected) Icon(Icons.Default.Check, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                }
            }
        }
    }
}

/**
 * A goal's window for one day. Opened with an override id it edits that
 * override (the id comes from `composite/day` or today's goal progress);
 * without one it creates one for `dayKey`.
 */
class GoalOverrideEditorScreen(
    private val model: SignedInModel,
    private val goalId: Int,
    dayKey: String,
    private val overrideId: Int?,
) : Screen() {
    override val isForm = true

    private enum class LoadState { Loading, Ready, Failed }

    private var date by mutableStateOf(model.boundary.localDate(dayKey) ?: LocalDate.now(model.boundary.zone))
    private var minimum by mutableStateOf<Long?>(null)
    private var maximum by mutableStateOf<Long?>(null)
    private var reason by mutableStateOf("")
    private var goalName by mutableStateOf<String?>(null)
    private var loadedGoalId by mutableStateOf<Int?>(null)
    private var loadState by mutableStateOf(if (overrideId == null) LoadState.Ready else LoadState.Loading)

    private val trimmedReason get() = reason.trim()
    private val isImpossible get() = minimum != null && maximum != null && minimum!! > maximum!!
    private val isValid get() = trimmedReason.isNotEmpty() && !isImpossible

    private suspend fun load() {
        val store = model.goals
        goalName = store.goalName(goalId)
        if (overrideId == null || loadState == LoadState.Ready) return
        loadState = LoadState.Loading
        try {
            val override = store.override(overrideId)
            if (override == null) {
                loadState = LoadState.Failed
                return
            }
            model.boundary.localDate(override.date)?.let { date = it }
            loadedGoalId = override.timeGoalId
            if (override.timeGoalId != goalId) goalName = store.goalName(override.timeGoalId)
            minimum = override.minimum
            maximum = override.maximum
            reason = override.reason
            loadState = LoadState.Ready
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            loadState = LoadState.Failed
        }
    }

    @Composable
    override fun Content(nav: Navigator) {
        val store = model.goals
        val boundary = model.boundary
        LaunchedEffect(Unit) { load() }
        FormScaffold(
            if (overrideId == null) "New override" else "Edit override",
            nav,
            this,
            "Save",
            confirmEnabled = isValid && loadState == LoadState.Ready && store.canEdit,
            isBusy = store.isMutating,
            onConfirm = {
                val input = GoalOverrideInput(
                    // The loaded override's goal wins: an edited goal gets a new id.
                    timeGoalId = loadedGoalId ?: goalId,
                    date = boundary.dayKey(date),
                    minimum = minimum,
                    maximum = maximum,
                    reason = trimmedReason,
                )
                model.launch {
                    val saved = if (overrideId != null) store.updateOverride(overrideId, input) else store.createOverride(input)
                    if (saved) nav.dismiss(this@GoalOverrideEditorScreen)
                }
            },
        ) {
            when (loadState) {
                LoadState.Loading -> Box(Modifier.fillMaxWidth().padding(top = 60.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
                LoadState.Failed -> EmptyState(
                    "Couldn't load this override",
                    "It may have been deleted, or the server couldn't be reached.",
                ) { TextButton(onClick = { model.launch { load() } }) { Text("Try Again") } }
                LoadState.Ready -> {
                    FormSection(footer = { FooterText("An override replaces this goal's normal minimum and maximum for the day you pick, and nothing else.") }) {
                        LabeledValue("Goal", goalName ?: "Goal $goalId")
                        RowDivider()
                        DateField("Date", date, boundary) { date = it }
                    }
                    FormSection(
                        title = "Limits for the day",
                        footer = when {
                            isImpossible -> { { FooterText("The minimum is above the maximum.", isError = true) } }
                            minimum == null && maximum == null -> { { FooterText("With neither limit set, the goal counts as met for this day whatever you track.") } }
                            else -> null
                        },
                    ) {
                        DurationField("Minimum", minimum) { minimum = it }
                        RowDivider()
                        DurationField("Maximum", maximum) { maximum = it }
                    }
                    FormSection(
                        title = "Reason",
                        footer = { FooterText("Required — it's what the day report shows next to the goal.", isError = trimmedReason.isEmpty()) },
                    ) {
                        OutlinedTextField(
                            reason,
                            { reason = it },
                            placeholder = { Text("Why this day is different") },
                            maxLines = 3,
                            modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp),
                        )
                    }
                    if (overrideId != null) {
                        FormSection {
                            DeleteButton(
                                "Delete Override",
                                "Delete this override?",
                                "The goal goes back to its normal limits for that day, and the day's percentage is recalculated.",
                                enabled = store.canEdit,
                            ) {
                                model.launch { if (store.deleteOverride(overrideId)) nav.dismiss(this@GoalOverrideEditorScreen) }
                            }
                        }
                    }
                }
            }
        }
        ErrorDialog("Couldn't do that", store.actionError) { store.actionError = null }
    }
}
