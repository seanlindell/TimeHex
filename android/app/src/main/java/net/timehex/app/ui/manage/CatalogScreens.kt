package net.timehex.app.ui.manage

import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Undo
import androidx.compose.material.icons.filled.DeleteForever
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.unit.dp
import net.timehex.app.format.HexColor
import net.timehex.app.model.Bucket
import net.timehex.app.model.BucketDeleteImpact
import net.timehex.app.model.CatalogIdentity
import net.timehex.app.model.Tag
import net.timehex.app.ui.SignedInModel
import net.timehex.app.ui.components.BucketChip
import net.timehex.app.ui.components.CatalogRow
import net.timehex.app.ui.components.ChipSize
import net.timehex.app.ui.components.CodeRules
import net.timehex.app.ui.components.ConfirmDialog
import net.timehex.app.ui.components.DeleteButton
import net.timehex.app.ui.components.ErrorDialog
import net.timehex.app.ui.components.FooterText
import net.timehex.app.ui.components.FormScaffold
import net.timehex.app.ui.components.FormSection
import net.timehex.app.ui.components.IdentityFields
import net.timehex.app.ui.components.RowDivider
import net.timehex.app.ui.components.TagChip
import net.timehex.app.ui.nav.Navigator
import net.timehex.app.ui.nav.Screen
import net.timehex.app.ui.theme.TimeHexTheme

/** Active buckets, then deleted ones with restore and delete-forever. */
class BucketManagementScreen(private val model: SignedInModel) : Screen() {
    private var pendingErase by mutableStateOf<Bucket?>(null)

    @Composable
    override fun Content(nav: Navigator) {
        val store = model.buckets
        LaunchedEffect(Unit) { store.load() }
        ManagementScaffold("Buckets", nav, this, store, "New bucket", { nav.push(BucketEditorScreen(model, null)) }) {
            FormSection(
                title = "Buckets",
                footer = { FooterText("A bucket is a category you track time against. Deleting one keeps its entries.") },
            ) {
                if (store.active.isEmpty() && (store.hasLoaded || store.loadError == null)) {
                    Text(
                        if (store.hasLoaded) "No buckets yet. Add one to start tracking." else "Loading…",
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(vertical = 12.dp),
                    )
                } else {
                    store.active.forEachIndexed { index, bucket ->
                        if (index > 0) RowDivider()
                        // Keyed by id, so an open menu stays with its bucket when a reload reorders the list.
                        key(bucket.id) {
                            CatalogRow(
                                chip = { BucketChip(bucket.code, bucket.color, size = ChipSize.Compact) },
                                name = bucket.name,
                                onClick = { nav.push(BucketEditorScreen(model, bucket)) },
                                enabled = store.canEdit,
                            ) {
                                RowMenu(bucket.name, store.canEdit) { model.launch { store.delete(bucket.id) } }
                            }
                        }
                    }
                }
            }
            if (store.deleted.isNotEmpty()) {
                FormSection(
                    title = "Deleted",
                    footer = {
                        FooterText("Deleted buckets keep their entries. Restore one to use it again, or delete it forever to erase both.")
                    },
                ) {
                    store.deleted.forEachIndexed { index, bucket ->
                        if (index > 0) RowDivider()
                        CatalogRow(
                            chip = { BucketChip(bucket.code, bucket.color, size = ChipSize.Compact) },
                            name = bucket.name,
                            onClick = null,
                            modifier = Modifier.alpha(if (store.canEdit) 1f else 0.6f),
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                IconButton(onClick = { model.launch { store.restore(bucket.id) } }, enabled = store.canEdit) {
                                    Icon(Icons.AutoMirrored.Filled.Undo, contentDescription = "Restore ${bucket.name}")
                                }
                                IconButton(
                                    onClick = { model.launch { if (store.prepareErase(bucket.id)) pendingErase = bucket } },
                                    enabled = store.canEdit,
                                ) {
                                    Icon(Icons.Default.DeleteForever, contentDescription = "Delete ${bucket.name} forever", tint = TimeHexTheme.colors.danger)
                                }
                            }
                        }
                    }
                }
            }
        }
        pendingErase?.let { bucket ->
            ConfirmDialog(
                "Permanently delete this bucket?",
                eraseWarning(bucket, store.deleteImpacts[bucket.id] ?: BucketDeleteImpact()),
                "Delete Forever",
                onConfirm = { model.launch { store.permanentlyDelete(bucket.id) } },
                onDismiss = { pendingErase = null },
            )
        }
    }

    private fun eraseWarning(bucket: Bucket, impact: BucketDeleteImpact): String {
        val count = impact.entryCount
        val entries = if (count == 1) "1 entry" else "$count entries"
        // As the web says it: the running timer's time is lost, not saved as an entry.
        val timer = if (impact.hasRunningTimer) {
            "A timer is running on ${bucket.name}. It will be deleted without saving an entry. "
        } else {
            ""
        }
        return "This cannot be undone. $timer$entries logged against ${bucket.name} will be deleted too, " +
            "along with the goals' links to it, and your day totals will be recalculated."
    }
}

/** The overflow menu standing in for iOS's swipe-to-delete. */
@Composable
internal fun RowMenu(name: String, enabled: Boolean, onDelete: () -> Unit) {
    var expanded by remember { mutableStateOf(false) }
    IconButton(onClick = { expanded = true }, enabled = enabled) {
        Icon(Icons.Default.MoreVert, contentDescription = "More actions for $name")
    }
    DropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
        DropdownMenuItem(
            text = { Text("Delete", color = TimeHexTheme.colors.danger) },
            onClick = {
                expanded = false
                onDelete()
            },
        )
    }
}

/** Name, code and colour for a bucket or a tag; the two forms differ only in their copy. */
abstract class IdentityEditorScreen(protected val model: SignedInModel, private val opened: CatalogIdentity?) : Screen() {
    override val isForm = true
    protected var name by mutableStateOf(opened?.name ?: "")
    protected var code by mutableStateOf(opened?.code ?: "")

    /** A colour the picker can't show is replaced by a random one, as on iOS, and saved only if changed. */
    private val openedColorHex = opened?.color?.takeIf { HexColor.parse(it) != null } ?: HexColor.random()
    protected var colorHex by mutableStateOf(openedColorHex)
    protected var isSaving by mutableStateOf(false)

    protected val savedColorHex: String get() = if (colorHex == openedColorHex) opened?.color ?: colorHex else colorHex
    protected val trimmedName get() = name.trim()
    protected val trimmedCode get() = code.trim()
    protected val isValid get() = CodeRules.isValidName(trimmedName) && CodeRules.isValid(trimmedCode, opened?.code)

    @Composable
    protected fun Editor(
        nav: Navigator,
        noun: String,
        actionError: String?,
        clearError: () -> Unit,
        save: suspend () -> Boolean,
        preview: @Composable () -> Unit,
        delete: (@Composable () -> Unit)?,
    ) {
        val title = if (opened == null) "New ${noun.lowercase()}" else "Edit ${noun.lowercase()}"
        FormScaffold(
            title,
            nav,
            this,
            if (opened == null) "Add" else "Save",
            confirmEnabled = isValid && !isSaving,
            isBusy = isSaving,
            onConfirm = {
                isSaving = true
                model.launch {
                    if (save()) nav.dismiss(this@IdentityEditorScreen)
                    isSaving = false
                }
            },
        ) {
            IdentityFields("$noun name", opened?.code, name, { name = it }, code, { code = it }, colorHex, { colorHex = it })
            FormSection {
                Row(Modifier.fillMaxWidth().padding(vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text("Preview", style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
                    preview()
                }
            }
            if (delete != null) FormSection { delete() }
        }
        ErrorDialog("Couldn't save", actionError, clearError)
    }
}

class BucketEditorScreen(model: SignedInModel, private val bucket: Bucket?) : IdentityEditorScreen(model, bucket) {
    @Composable
    override fun Content(nav: Navigator) {
        val store = model.buckets
        Editor(
            nav,
            "Bucket",
            store.actionError,
            { store.actionError = null },
            save = {
                if (bucket == null) store.create(trimmedName, trimmedCode, savedColorHex) else store.update(bucket, trimmedName, trimmedCode, savedColorHex)
            },
            preview = { BucketChip(trimmedCode.ifEmpty { "—" }, colorHex) },
            delete = bucket?.let {
                {
                    DeleteButton(
                        "Delete Bucket",
                        "Delete this bucket?",
                        "Entries already logged against it are kept and still count toward your goals, " +
                            "but you won't be able to start new timers in it. You can restore it later.",
                        enabled = !isSaving,
                    ) {
                        nav.dismiss(this)
                        model.launch { store.delete(it.id) }
                    }
                }
            },
        )
    }
}

class TagManagementScreen(private val model: SignedInModel) : Screen() {
    @Composable
    override fun Content(nav: Navigator) {
        val store = model.tags
        LaunchedEffect(Unit) { store.load() }
        ManagementScaffold("Tags", nav, this, store, "New tag", { nav.push(TagEditorScreen(model, null)) }) {
            FormSection(
                footer = {
                    FooterText(
                        "Tags add a second dimension to an entry — what you were doing, on top of which bucket it counts toward. " +
                            "Deleting one removes it from every entry it was on.",
                    )
                },
            ) {
                if (store.tags.isEmpty() && (store.hasLoaded || store.loadError == null)) {
                    Text(
                        if (store.hasLoaded) "No tags yet." else "Loading…",
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(vertical = 12.dp),
                    )
                } else {
                    store.tags.forEachIndexed { index, tag ->
                        if (index > 0) RowDivider()
                        CatalogRow(
                            chip = { TagChip(tag.code, tag.color) },
                            name = tag.name,
                            onClick = { nav.push(TagEditorScreen(model, tag)) },
                            enabled = store.canEdit,
                        )
                    }
                }
            }
        }
    }
}

class TagEditorScreen(model: SignedInModel, private val tag: Tag?) : IdentityEditorScreen(model, tag) {
    @Composable
    override fun Content(nav: Navigator) {
        val store = model.tags
        Editor(
            nav,
            "Tag",
            store.actionError,
            { store.actionError = null },
            save = { if (tag == null) store.create(trimmedName, trimmedCode, savedColorHex) else store.update(tag, trimmedName, trimmedCode, savedColorHex) },
            preview = { TagChip(trimmedCode.ifEmpty { "—" }, colorHex) },
            delete = tag?.let {
                {
                    DeleteButton(
                        "Delete Tag",
                        "Delete this tag?",
                        "It is removed from every entry and flow it was attached to. This cannot be undone.",
                        enabled = !isSaving,
                    ) {
                        nav.dismiss(this)
                        model.launch { store.delete(it.id) }
                    }
                }
            },
        )
    }
}
