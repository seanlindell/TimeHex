package net.timehex.app.ui.track

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import net.timehex.app.format.DurationFormatter
import net.timehex.app.model.CurrentFlow
import net.timehex.app.model.Entry
import net.timehex.app.ui.SignedInModel
import net.timehex.app.ui.components.DateTimeField
import net.timehex.app.ui.components.FooterText
import net.timehex.app.ui.components.FormScaffold
import net.timehex.app.ui.components.FormSection
import net.timehex.app.ui.components.NavigationRow
import net.timehex.app.ui.components.RowDivider
import net.timehex.app.ui.nav.Navigator
import net.timehex.app.ui.nav.Screen
import java.time.Instant

/** Rewrites the running flow in place (wrong bucket, description or tags); nothing is banked. */
class AdjustFlowScreen(private val model: SignedInModel, private val observed: CurrentFlow) : Screen() {
    override val isForm = true
    private var bucketId by mutableStateOf(observed.timeBucketId)
    private var description by mutableStateOf(observed.description.orEmpty())
    private var tagIds by mutableStateOf(observed.tags.sorted())
    private var baselineObserved by mutableStateOf(observed)
    private var seenCatalogVersion = model.tracking.catalogVersion

    @Composable
    override fun Content(nav: Navigator) {
        val store = model.tracking
        val catalogVersion = store.catalogVersion
        LaunchedEffect(catalogVersion) {
            if (catalogVersion > 0 && catalogVersion != seenCatalogVersion) {
                seenCatalogVersion = catalogVersion
                val pruned = pruneDeletedTags(tagIds, store.tags, catalogVersion)
                if (pruned != tagIds) tagIds = pruned
                val prunedBaseline = pruneDeletedTags(baselineObserved.tags, store.tags, catalogVersion)
                if (prunedBaseline != baselineObserved.tags) baselineObserved = baselineObserved.copy(tags = prunedBaseline)
            }
        }
        FormScaffold("Adjust timer", nav, this, "Save", bucketId != null, onConfirm = {
            val bucket = bucketId ?: return@FormScaffold
            nav.dismiss(this)
            model.launch { store.adjustFlow(bucket, description.trim(), tagIds, baselineObserved) }
        }) {
            FormSection("Bucket") {
                NavigationRow("Bucket", onClick = {
                    nav.push(BucketPickerScreen(model, "Bucket", bucketId, isForm = false) { bucketId = it })
                }) { BucketValue(store.buckets.firstOrNull { it.id == bucketId }) }
            }
            FormSection("Description") {
                OutlinedTextField(
                    description,
                    { description = it },
                    placeholder = { Text("What are you working on?") },
                    maxLines = 3,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
            FormSection(footer = { FooterText("The timer keeps running from where it started — nothing is saved to today's entries.") }) {
                NavigationRow("Tags", onClick = {
                    nav.push(TagPickerScreen(model, tagIds, onChange = { tagIds = it }))
                }) { TagSummary(store.tags.filter { it.id in tagIds }) }
            }
        }
    }
}

/** Banks everything up to a moment as an entry and keeps the timer running, optionally in another bucket. */
class SplitFlowScreen(private val model: SignedInModel, private val observed: CurrentFlow) : Screen() {
    override val isForm = true
    private val start: Instant = observed.startInstant ?: Instant.now()
    private val now: Instant = maxOf(start, Instant.now())
    private var splitPoint by mutableStateOf(now)
    private var bucketId by mutableStateOf(observed.timeBucketId)
    private var description by mutableStateOf(observed.description.orEmpty())

    @Composable
    override fun Content(nav: Navigator) {
        val store = model.tracking
        val boundary = model.boundary
        val elapsedSeconds = (now.toEpochMilli() - start.toEpochMilli()) / 1000.0
        val quickOffsets = listOf(5, 15, 30, 60).filter { it * 60 < elapsedSeconds }
        val banked = ((splitPoint.toEpochMilli() - start.toEpochMilli()) / 1000.0).coerceAtLeast(0.0)
        FormScaffold("Split timer", nav, this, "Split", splitPoint > start, onConfirm = {
            nav.dismiss(this)
            model.launch { store.splitFlow(splitPoint, bucketId, description.trim(), observed) }
        }) {
            FormSection(
                "Split point",
                footer = {
                    FooterText(
                        "Saves ${DurationFormatter.compact(banked)} as an entry in " +
                            "${observed.timeBucketName ?: "this bucket"}, then keeps the timer running.",
                    )
                },
            ) {
                DateTimeField("Split at", splitPoint, boundary, { splitPoint = it }, start..now)
                if (quickOffsets.isNotEmpty()) {
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        quickOffsets.forEach { minutes ->
                            OutlinedButton(onClick = { splitPoint = now.minusSeconds(minutes * 60L) }) { Text("${minutes}m ago") }
                        }
                    }
                }
            }
            FormSection("Keep tracking as") {
                NavigationRow("Bucket", onClick = {
                    nav.push(BucketPickerScreen(model, "Bucket", bucketId, isForm = false) { bucketId = it })
                }) { BucketValue(store.buckets.firstOrNull { it.id == bucketId }) }
                RowDivider()
                OutlinedTextField(
                    description,
                    { description = it },
                    label = { Text("Description") },
                    maxLines = 3,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }
    }
}

/** Replaces an entry with two meeting at a chosen moment. */
class SplitEntryScreen(private val model: SignedInModel, private val entry: Entry) : Screen() {
    override val isForm = true
    private var splitPoint by mutableStateOf(entry.start.plusMillis((entry.duration * 500).toLong()))

    @Composable
    override fun Content(nav: Navigator) {
        val valid = splitPoint > entry.start && splitPoint < entry.end
        FormScaffold("Split entry", nav, this, "Split", valid, onConfirm = {
            nav.dismiss(this)
            model.launch { model.tracking.splitEntry(entry.id, splitPoint) }
        }) {
            FormSection(
                footer = {
                    if (!valid) {
                        FooterText("Pick a moment inside the entry.")
                    } else {
                        val first = (splitPoint.toEpochMilli() - entry.start.toEpochMilli()) / 1000.0
                        val second = (entry.end.toEpochMilli() - splitPoint.toEpochMilli()) / 1000.0
                        FooterText(
                            "Becomes ${DurationFormatter.compact(first)} + ${DurationFormatter.compact(second)}, " +
                                "both in ${entry.timeBucketName ?: "the same bucket"}.",
                        )
                    }
                },
            ) {
                DateTimeField("Split at", splitPoint, model.boundary, { splitPoint = it }, entry.start..entry.end)
            }
        }
    }
}
