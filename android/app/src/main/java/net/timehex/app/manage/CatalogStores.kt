package net.timehex.app.manage

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import net.timehex.app.api.ApiClient
import net.timehex.app.api.ApiError
import net.timehex.app.api.GoalOverrideInput
import net.timehex.app.api.TransportFailure
import net.timehex.app.api.bucketDeleteImpact
import net.timehex.app.api.buckets
import net.timehex.app.api.createBucket
import net.timehex.app.api.createGoal
import net.timehex.app.api.createGoalOverride
import net.timehex.app.api.createTag
import net.timehex.app.api.deleteBucket
import net.timehex.app.api.deleteGoal
import net.timehex.app.api.deleteGoalOverride
import net.timehex.app.api.deleteTag
import net.timehex.app.api.deletedBuckets
import net.timehex.app.api.editBucket
import net.timehex.app.api.editGoal
import net.timehex.app.api.editGoalOverride
import net.timehex.app.api.editTag
import net.timehex.app.api.goal
import net.timehex.app.api.goalOverride
import net.timehex.app.api.goalRanges
import net.timehex.app.api.goals
import net.timehex.app.api.permanentlyDeleteBucket
import net.timehex.app.api.restoreBucket
import net.timehex.app.api.tags
import net.timehex.app.model.ActionResult
import net.timehex.app.model.Bucket
import net.timehex.app.model.BucketDeleteImpact
import net.timehex.app.model.CatalogIdentity
import net.timehex.app.model.Goal
import net.timehex.app.model.GoalOverride
import net.timehex.app.model.Tag
import net.timehex.app.net.ConnectivityReporting
import net.timehex.app.tracking.ActionOutcome
import net.timehex.app.tracking.outcome
import net.timehex.app.ui.CatalogRevision

/** Only the fields that changed, so a stale web edit to another field isn't overwritten. */
data class CatalogFieldChanges(val name: String?, val code: String?, val color: String?) {
    val isEmpty: Boolean get() = name == null && code == null && color == null

    companion object {
        fun of(name: String, code: String, color: String, opened: CatalogIdentity) = CatalogFieldChanges(
            name = name.takeIf { it != opened.name },
            code = code.takeIf { it != opened.code },
            color = color.takeIf { it != opened.color },
        )
    }
}

/** The goal override endpoints put their user-facing refusal in `ResponseObject`. */
val ActionResult<String>.userFacingOutcome: ActionOutcome get() = ActionOutcome(success, responseObject ?: message)

/**
 * What the management stores share: a mutation refused offline, every failure
 * surfaced as `actionError`, a reload after success, and a catalog bump so the
 * Track, Goals and History screens re-read.
 */
abstract class CatalogStore(
    protected val connectivity: ConnectivityReporting,
    protected val catalog: CatalogRevision,
) {
    var isMutating by mutableStateOf(false)
        protected set
    var actionError by mutableStateOf<String?>(null)
    var hasLoaded by mutableStateOf(false)
        protected set
    var loadError by mutableStateOf<ApiError?>(null)
        protected set

    val isOffline: Boolean get() = !connectivity.isOnline || loadError?.isOffline == true
    val canEdit: Boolean get() = !isOffline && !isMutating

    abstract suspend fun load()

    protected suspend fun loading(block: suspend () -> Unit) {
        try {
            block()
            loadError = null
            hasLoaded = true
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (error: ApiError) {
            loadError = error
        } catch (_: Exception) {
            loadError = ApiError.Transport(TransportFailure.Unknown)
        }
    }

    protected suspend fun perform(fallback: String, action: suspend () -> ActionOutcome): Boolean {
        if (!connectivity.isOnline) {
            actionError = ActionOutcome.OFFLINE
            return false
        }
        isMutating = true
        try {
            val outcome = try {
                action()
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (error: ApiError) {
                actionError = error.userMessage
                return false
            } catch (_: Exception) {
                actionError = fallback
                return false
            }
            if (!outcome.success) {
                actionError = outcome.message.ifEmpty { fallback }
                return false
            }
            // Still mutating while the catalog is re-read: the form's Save stays disabled until it closes.
            load()
            catalog.bump()
        } finally {
            isMutating = false
        }
        return true
    }
}

class BucketManagementStore(private val client: ApiClient, connectivity: ConnectivityReporting, catalog: CatalogRevision) :
    CatalogStore(connectivity, catalog) {
    var active by mutableStateOf<List<Bucket>>(emptyList())
        private set
    var deleted by mutableStateOf<List<Bucket>>(emptyList())
        private set
    val deleteImpacts = mutableStateMapOf<Int, BucketDeleteImpact>()

    override suspend fun load() = loading {
        coroutineScope {
            val activeRequest = async { client.buckets() }
            val deletedRequest = async { client.deletedBuckets() }
            val loadedActive = activeRequest.await()
            val loadedDeleted = deletedRequest.await()
            active = loadedActive
            deleted = loadedDeleted
        }
    }

    /** Fetches what erasing would take with it (entries, a running timer), for the confirmation. */
    suspend fun prepareErase(id: Int): Boolean {
        if (!canEdit) return false
        isMutating = true
        try {
            val impact = try {
                client.bucketDeleteImpact(id)
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (_: Exception) {
                null
            }
            if (impact == null || deleted.none { it.id == id }) {
                actionError = "Couldn't check how many entries would be deleted. Please try again."
                return false
            }
            deleteImpacts[id] = impact
            return true
        } finally {
            isMutating = false
        }
    }

    suspend fun create(name: String, code: String, colorHex: String) =
        perform("Couldn't create the bucket.") { client.createBucket(name, code, colorHex).outcome }

    suspend fun update(bucket: Bucket, name: String, code: String, colorHex: String): Boolean {
        val changes = CatalogFieldChanges.of(name, code, colorHex, bucket)
        if (changes.isEmpty) return true
        return perform("Couldn't save the bucket.") {
            client.editBucket(bucket.id, changes.name, changes.code, changes.color).outcome
        }
    }

    suspend fun delete(id: Int) = perform("Couldn't delete the bucket.") { client.deleteBucket(id).outcome }

    suspend fun restore(id: Int) = perform("Couldn't restore the bucket.") { client.restoreBucket(id).outcome }

    suspend fun permanentlyDelete(id: Int) =
        perform("Couldn't permanently delete the bucket.") { client.permanentlyDeleteBucket(id).outcome }
}

class TagManagementStore(private val client: ApiClient, connectivity: ConnectivityReporting, catalog: CatalogRevision) :
    CatalogStore(connectivity, catalog) {
    var tags by mutableStateOf<List<Tag>>(emptyList())
        private set

    override suspend fun load() = loading { tags = client.tags() }

    suspend fun create(name: String, code: String, colorHex: String) =
        perform("Couldn't create the tag.") { client.createTag(name, code, colorHex).outcome }

    suspend fun update(tag: Tag, name: String, code: String, colorHex: String): Boolean {
        val changes = CatalogFieldChanges.of(name, code, colorHex, tag)
        if (changes.isEmpty) return true
        return perform("Couldn't save the tag.") { client.editTag(tag.id, changes.name, changes.code, changes.color).outcome }
    }

    suspend fun delete(id: Int) = perform("Couldn't delete the tag.") { client.deleteTag(id).outcome }
}

class GoalManagementStore(private val client: ApiClient, connectivity: ConnectivityReporting, catalog: CatalogRevision) :
    CatalogStore(connectivity, catalog) {
    var goals by mutableStateOf<List<Goal>>(emptyList())
        private set
    var activeBuckets by mutableStateOf<List<Bucket>>(emptyList())
        private set
    var deletedBuckets by mutableStateOf<List<Bucket>>(emptyList())
        private set

    /** A goal may already count a deleted bucket, so both lists are offered. */
    val selectableBuckets: List<Bucket> get() = activeBuckets + deletedBuckets

    fun bucket(id: Int): Bucket? = selectableBuckets.firstOrNull { it.id == id }

    val catalogRevision: Int get() = catalog.value

    suspend fun loadIfNeeded() {
        if (!hasLoaded) load()
    }

    override suspend fun load() = loading {
        coroutineScope {
            val goalsRequest = async { client.goals() }
            val activeRequest = async { client.buckets() }
            val deletedRequest = async { client.deletedBuckets() }
            val loadedGoals = goalsRequest.await()
            val loadedActive = activeRequest.await()
            val loadedDeleted = deletedRequest.await()
            goals = loadedGoals
            activeBuckets = loadedActive
            deletedBuckets = loadedDeleted
        }
    }

    /** Null when the goal is gone (it may have been superseded by an edit elsewhere). */
    suspend fun draft(goalId: Int): GoalDraft? = coroutineScope {
        val goalRequest = async { client.goal(goalId) }
        val rangesRequest = async { client.goalRanges(goalId) }
        val goal = goalRequest.await() ?: return@coroutineScope null
        GoalDraft.of(goal, rangesRequest.await())
    }

    suspend fun create(draft: GoalDraft) = perform("Couldn't create the goal.") { client.createGoal(draft.input).outcome }

    suspend fun update(id: Int, draft: GoalDraft) = perform("Couldn't save the goal.") { client.editGoal(id, draft.input).outcome }

    suspend fun delete(id: Int) = perform("Couldn't delete the goal.") { client.deleteGoal(id).outcome }

    suspend fun override(id: Int): GoalOverride? = client.goalOverride(id)

    suspend fun goalName(id: Int): String? = goals.firstOrNull { it.id == id }?.name ?: try {
        client.goal(id)?.name
    } catch (cancelled: CancellationException) {
        throw cancelled
    } catch (_: Exception) {
        null
    }

    suspend fun createOverride(input: GoalOverrideInput) =
        perform("Couldn't create the override.") { client.createGoalOverride(input).userFacingOutcome }

    suspend fun updateOverride(id: Int, input: GoalOverrideInput) =
        perform("Couldn't save the override.") { client.editGoalOverride(id, input).userFacingOutcome }

    suspend fun deleteOverride(id: Int) =
        perform("Couldn't delete the override.") { client.deleteGoalOverride(id).userFacingOutcome }
}
