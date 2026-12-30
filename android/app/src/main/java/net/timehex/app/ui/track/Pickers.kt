package net.timehex.app.ui.track

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import net.timehex.app.model.Bucket
import net.timehex.app.model.Tag
import net.timehex.app.ui.SignedInModel
import net.timehex.app.ui.components.BucketChip
import net.timehex.app.ui.components.ChipSize
import net.timehex.app.ui.components.EmptyState
import net.timehex.app.ui.components.TagChip
import net.timehex.app.ui.manage.BucketManagementScreen
import net.timehex.app.ui.manage.TagManagementScreen
import net.timehex.app.ui.nav.Navigator
import net.timehex.app.ui.nav.Screen
import net.timehex.app.ui.nav.ScreenTopBar
import net.timehex.app.ui.theme.TimeHexType
import net.timehex.app.ui.theme.bucketColor

/**
 * A searchable grid of buckets, recents first. Used as a form of its own
 * (start, switch) and inside forms (adjust, split, entry editor).
 */
class BucketPickerScreen(
    private val model: SignedInModel,
    private val title: String,
    private val selectedId: Int?,
    override val isForm: Boolean,
    private val onSelect: (Int) -> Unit,
) : Screen() {
    private var query by mutableStateOf("")

    @Composable
    override fun Content(nav: Navigator) {
        // Opened straight from the "Start tracking" shortcut, or while Track is reloading, the picker
        // covers Track before its load reads the catalog, and that load ends with Track's composition;
        // this one runs in the model's scope.
        LaunchedEffect(Unit) { if (model.tracking.catalogStale) model.launch { model.tracking.load() } }
        val buckets = model.tracking.orderedBuckets
        val trimmed = query.trim()
        val matches = if (trimmed.isEmpty()) {
            buckets
        } else {
            buckets.filter { it.name.contains(trimmed, ignoreCase = true) || it.code.contains(trimmed, ignoreCase = true) }
        }
        Scaffold(topBar = { ScreenTopBar(title, nav, this) }) { padding ->
            LazyVerticalGrid(
                columns = GridCells.Adaptive(108.dp),
                modifier = Modifier.fillMaxSize().padding(padding),
                contentPadding = androidx.compose.foundation.layout.PaddingValues(16.dp),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                if (buckets.isNotEmpty()) {
                    item(span = { GridItemSpan(maxLineSpan) }) {
                        OutlinedTextField(
                            value = query,
                            onValueChange = { query = it },
                            placeholder = { Text("Find a bucket") },
                            leadingIcon = { Icon(Icons.Default.Search, null) },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }
                }
                if (buckets.isEmpty()) {
                    item(span = { GridItemSpan(maxLineSpan) }) {
                        EmptyState("No buckets yet", "Buckets are the categories you track time against.") {
                            TextButton(onClick = { nav.push(BucketManagementScreen(model)) }) { Text("Add a bucket") }
                        }
                    }
                } else {
                    items(matches, key = { it.id }) { bucket ->
                        BucketTile(bucket, bucket.id == selectedId) {
                            nav.dismiss(this@BucketPickerScreen)
                            onSelect(bucket.id)
                        }
                    }
                    if (matches.isEmpty()) {
                        item(span = { GridItemSpan(maxLineSpan) }) {
                            EmptyState("No results", "No bucket matches \"$trimmed\".")
                        }
                    }
                    item(span = { GridItemSpan(maxLineSpan) }) {
                        TextButton(onClick = { nav.push(BucketManagementScreen(model)) }) { Text("Manage buckets") }
                    }
                }
            }
        }
    }
}

@Composable
private fun BucketTile(bucket: Bucket, isSelected: Boolean, onClick: () -> Unit) {
    val color = bucketColor(bucket.color)
    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(12.dp),
        color = color.copy(alpha = 0.13f),
        border = BorderStroke(if (isSelected) 2.dp else 1.dp, color.copy(alpha = if (isSelected) 0.9f else 0.35f)),
        modifier = Modifier
            .heightIn(min = 76.dp)
            .semantics(mergeDescendants = true) {
                contentDescription = "${bucket.name}, ${bucket.code}"
                selected = isSelected
            },
    ) {
        Column(
            Modifier.padding(horizontal = 6.dp, vertical = 10.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(bucket.code, style = TimeHexType.code, color = color, maxLines = 1)
                if (isSelected) Icon(Icons.Default.Check, contentDescription = null, tint = color, modifier = Modifier.size(16.dp))
            }
            Text(
                bucket.name,
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 2,
                textAlign = TextAlign.Center,
            )
        }
    }
}

/**
 * Drops ids that no longer exist in [available] once a fresh catalog has loaded
 * ([catalogVersion] > 0). Never prunes while the catalog is still loading
 * (version 0), so an empty list can't wipe a draft's existing selection.
 */
internal fun pruneDeletedTags(selection: Collection<Int>, available: List<Tag>, catalogVersion: Int): List<Int> {
    if (catalogVersion <= 0) return selection.toList()
    val valid = available.mapTo(HashSet()) { it.id }
    return selection.filter { it in valid }
}

/**
 * Multi-select tags. As a form of its own (the running flow's tags) it saves
 * with a button; inside another form it edits that form's selection directly.
 */
class TagPickerScreen(
    private val model: SignedInModel,
    initialSelection: Collection<Int>,
    /** Receives both the desired tag ids and the pruned baseline. */
    private val onSave: ((List<Int>, List<Int>) -> Unit)? = null,
    private val onChange: ((List<Int>) -> Unit)? = null,
) : Screen() {
    private var baseline by mutableStateOf(initialSelection.toSet())
    private var selection by mutableStateOf(initialSelection.toSet())
    private var seenCatalogVersion = model.tracking.catalogVersion
    override val isForm: Boolean get() = onSave != null

    @Composable
    override fun Content(nav: Navigator) {
        // Opened while Track's load is still reading the catalog, the picker covers Track and that
        // load ends with Track's composition; this one runs in the model's scope.
        LaunchedEffect(Unit) { if (model.tracking.catalogStale) model.launch { model.tracking.load() } }
        val tags = model.tracking.tags
        val catalogVersion = model.tracking.catalogVersion
        LaunchedEffect(catalogVersion) {
            if (catalogVersion > 0 && catalogVersion != seenCatalogVersion) {
                seenCatalogVersion = catalogVersion
                val pruned = pruneDeletedTags(selection, tags, catalogVersion).toSet()
                if (pruned != selection) {
                    selection = pruned
                    onChange?.invoke(pruned.sorted())
                }
                val prunedBaseline = pruneDeletedTags(baseline, tags, catalogVersion).toSet()
                if (prunedBaseline != baseline) {
                    baseline = prunedBaseline
                }
            }
        }
        Scaffold(
            topBar = {
                ScreenTopBar("Tags", nav, this, actions = {
                    if (onSave != null) {
                        TextButton(onClick = {
                            nav.dismiss(this@TagPickerScreen)
                            onSave.invoke(selection.sorted(), baseline.sorted())
                        }, enabled = selection != baseline) { Text("Save") }
                    }
                })
            },
        ) { padding ->
            LazyColumn(Modifier.fillMaxSize().padding(padding), contentPadding = androidx.compose.foundation.layout.PaddingValues(16.dp)) {
                if (tags.isEmpty()) {
                    item {
                        EmptyState(
                            "No tags yet",
                            "Tags add a second dimension to an entry — what you were doing, on top of which bucket it counts toward.",
                        )
                    }
                }
                items(tags, key = { it.id }) { tag ->
                    TagRow(tag, tag.id in selection) {
                        selection = if (tag.id in selection) selection - tag.id else selection + tag.id
                        onChange?.invoke(selection.sorted())
                    }
                }
                item {
                    TextButton(onClick = { nav.push(TagManagementScreen(model)) }) { Text("Manage tags") }
                }
            }
        }
    }
}

@Composable
private fun TagRow(tag: Tag, isSelected: Boolean, onClick: () -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 48.dp)
            .clickable(role = Role.Checkbox, onClick = onClick)
            .semantics { selected = isSelected }
            .padding(vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        TagChip(tag.code, tag.color)
        Text(tag.name, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
        if (isSelected) Icon(Icons.Default.Check, contentDescription = "Selected", tint = MaterialTheme.colorScheme.primary)
    }
}

/** The chosen bucket as a form row's value. */
@Composable
fun BucketValue(bucket: Bucket?) {
    if (bucket == null) {
        Text("Choose", color = MaterialTheme.colorScheme.onSurfaceVariant)
    } else {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            BucketChip(bucket.code, bucket.color, size = ChipSize.Compact)
            Text(bucket.name, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
        }
    }
}

/** The chosen tags as a form row's value. */
@Composable
fun TagSummary(tags: List<Tag>) {
    when {
        tags.isEmpty() -> Text("None", color = MaterialTheme.colorScheme.onSurfaceVariant)
        tags.size > 3 -> Text("${tags.size} selected", color = MaterialTheme.colorScheme.onSurfaceVariant)
        else -> Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) { tags.forEach { TagChip(it.code, it.color) } }
    }
    Spacer(Modifier.size(0.dp))
}
