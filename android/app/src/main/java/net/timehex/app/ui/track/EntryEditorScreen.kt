package net.timehex.app.ui.track

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import java.time.Duration
import kotlinx.coroutines.launch
import net.timehex.app.api.createEntry
import net.timehex.app.api.deleteEntry
import net.timehex.app.format.DurationFormatter
import net.timehex.app.model.Bucket
import net.timehex.app.model.Entry
import net.timehex.app.tracking.ActionOutcome
import net.timehex.app.tracking.EntryDraft
import net.timehex.app.ui.SignedInModel
import net.timehex.app.ui.components.ConfirmDialog
import net.timehex.app.ui.components.DateTimeField
import net.timehex.app.ui.components.FooterText
import net.timehex.app.ui.components.FormScaffold
import net.timehex.app.ui.components.FormSection
import net.timehex.app.ui.components.LabeledValue
import net.timehex.app.ui.components.NavigationRow
import net.timehex.app.ui.components.RowDivider
import net.timehex.app.ui.nav.Navigator
import net.timehex.app.ui.nav.Screen
import net.timehex.app.ui.theme.TimeHexTheme

/**
 * Adds an entry by hand or edits one. Failures stay on the form, so nothing
 * typed is lost; a create whose answer never arrived asks before trying again,
 * since the first attempt may have landed.
 */
class EntryEditorScreen(
    private val model: SignedInModel,
    initial: EntryDraft,
    private val entry: Entry?,
) : Screen() {
    override val isForm = true
    private var draft by mutableStateOf(initial)
    private var isSubmitting by mutableStateOf(false)
    private var submissionError by mutableStateOf<String?>(null)
    private var hasUnconfirmedCreate by mutableStateOf(false)
    private var confirmingRetry by mutableStateOf(false)
    private var confirmingDelete by mutableStateOf(false)
    private var seenCatalogVersion = model.tracking.catalogVersion
    private val isCreating get() = entry == null

    private fun update(transform: (EntryDraft) -> EntryDraft) {
        draft = transform(draft)
        submissionError = null
    }

    @Composable
    override fun Content(nav: Navigator) {
        val store = model.tracking
        val boundary = model.boundary
        val problem = draft.intervalProblem()
        val catalogVersion = store.catalogVersion
        LaunchedEffect(catalogVersion) {
            if (catalogVersion > 0 && catalogVersion != seenCatalogVersion) {
                seenCatalogVersion = catalogVersion
                val pruned = draft.pruneDeletedTags(store.tags, catalogVersion)
                if (pruned != draft) update { pruned }
            }
        }

        fun submit(action: suspend () -> ActionOutcome) {
            if (isSubmitting) return
            isSubmitting = true
            submissionError = null
            model.launch {
                val result = action()
                if (result.success) {
                    nav.dismiss(this@EntryEditorScreen)
                } else {
                    if (isCreating && result.isUnconfirmed) hasUnconfirmedCreate = true
                    submissionError = result.message
                    // Announced by the error banner's live region.
                    isSubmitting = false
                }
            }
        }

        val normalized = { draft.copy(description = draft.description.trim()) }
        FormScaffold(
            if (isCreating) "New entry" else "Edit entry",
            nav,
            this,
            if (isCreating) "Add" else "Save",
            confirmEnabled = !isSubmitting && draft.isValid,
            isBusy = isSubmitting,
            onConfirm = {
                if (hasUnconfirmedCreate) {
                    confirmingRetry = true
                } else {
                    val toSave = normalized()
                    submit { if (entry != null) store.updateEntry(entry, toSave) else store.createEntry(toSave) }
                }
            },
        ) {
            submissionError?.let {
                Surface(color = MaterialTheme.colorScheme.errorContainer, shape = MaterialTheme.shapes.medium, modifier = Modifier.fillMaxWidth().padding(top = 8.dp)) {
                    Text(
                        it,
                        color = MaterialTheme.colorScheme.onErrorContainer,
                        modifier = Modifier.padding(16.dp).semantics { liveRegion = LiveRegionMode.Polite },
                    )
                }
            }
            FormSection {
                NavigationRow("Bucket", enabled = !isSubmitting, onClick = {
                    nav.push(BucketPickerScreen(model, "Bucket", draft.bucketId, isForm = false) { id -> update { it.copy(bucketId = id) } })
                }) { BucketValue(store.buckets.firstOrNull { it.id == draft.bucketId }) }
            }
            FormSection(footer = problem?.let { { FooterText(it, isError = true) } }) {
                DateTimeField("Start", draft.start, boundary, { value -> update { it.copy(start = value) } })
                RowDivider()
                DateTimeField("End", draft.end, boundary, { value -> update { it.copy(end = value) } })
                RowDivider()
                LabeledValue("Duration", if (problem == null) DurationFormatter.compact(draft.duration) else "—")
            }
            FormSection("Description") {
                OutlinedTextField(
                    draft.description,
                    { value -> update { it.copy(description = value) } },
                    placeholder = { Text("Optional") },
                    maxLines = 3,
                    enabled = !isSubmitting,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
            FormSection {
                NavigationRow("Tags", enabled = !isSubmitting, onClick = {
                    nav.push(TagPickerScreen(model, draft.tagIds, onChange = { ids -> update { it.copy(tagIds = ids) } }))
                }) { TagSummary(store.tags.filter { it.id in draft.tagIds }) }
            }
            if (entry != null) {
                FormSection {
                    TextButton(onClick = { confirmingDelete = true }, enabled = !isSubmitting) {
                        Icon(Icons.Default.Delete, contentDescription = null, tint = TimeHexTheme.colors.error)
                        Text("Delete Entry", color = TimeHexTheme.colors.error, modifier = Modifier.padding(start = 8.dp))
                    }
                }
            }
        }
        if (confirmingRetry) {
            ConfirmDialog(
                "Add this entry again?",
                "The previous request may have succeeded. Adding again could create a duplicate.",
                "Add Again",
                destructive = false,
                onConfirm = { submit { store.createEntry(normalized()) } },
                onDismiss = { confirmingRetry = false },
            )
        }
        if (confirmingDelete && entry != null) {
            ConfirmDialog(
                "Delete this entry?",
                "The time it recorded is removed from today's totals and your goals.",
                "Delete",
                onConfirm = { submit { store.deleteEntry(entry.id) } },
                onDismiss = { confirmingDelete = false },
            )
        }
    }
}
