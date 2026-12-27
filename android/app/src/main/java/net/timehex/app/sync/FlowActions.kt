package net.timehex.app.sync

import kotlinx.coroutines.CancellationException
import net.timehex.app.api.ApiClient
import net.timehex.app.api.ApiError
import net.timehex.app.api.currentFlow
import net.timehex.app.api.startFlow
import net.timehex.app.api.stopFlow
import net.timehex.app.format.DurationFormatter
import net.timehex.app.model.ActionResult

/**
 * Flow actions taken outside the app's screens: widget buttons, the
 * notification's Stop, launcher shortcuts. Each returns the sentence to show
 * the user (a toast), success or failure, the way the iOS intents speak a dialog.
 */
class FlowActions(
    private val sync: TrackingSync,
    private val recents: BucketRecents,
    /** Null when nobody is signed in. */
    private val clientProvider: () -> ApiClient?,
) {
    class Outcome(val message: String, val succeeded: Boolean)

    suspend fun start(bucketId: Int, bucketName: String): Outcome = run { client, claim ->
        val result = client.startFlow(bucketId = bucketId)
        if (!result.success) {
            sync.refresh(client, claim)
            return@run failure(result)
        }
        if (sync.snapshots.isCurrent(claim)) recents.record(bucketId)
        sync.refresh(client, claim)
        Outcome("Tracking $bucketName.", true)
    }

    suspend fun stop(): Outcome = run { client, claim ->
        val flow = client.currentFlow()
        if (!flow.isRunning) {
            // The server says nothing runs: take down a timer the surfaces still show.
            sync.publishFlow(null, claim)
            sync.refresh(client, claim)
            return@run Outcome("Nothing is running.", true)
        }
        // Guarded by the start time: a flow switched elsewhere meanwhile isn't stopped by mistake.
        val result = client.stopFlow(expectedStartTime = flow.startSeconds)
        // A confirmed stop takes the timer down now, so a refresh that fails can't leave it counting.
        if (result.success) sync.publishFlow(null, claim)
        sync.refresh(client, claim)
        if (!result.success) return@run failure(result)
        val bucket = flow.timeBucketName ?: "your flow"
        val elapsed = flow.elapsed()?.let(DurationFormatter::compact)
        Outcome(if (elapsed != null) "Stopped $bucket after $elapsed." else "Stopped $bucket.", true)
    }

    suspend fun refresh(): Outcome = run { client, claim ->
        val flow = client.currentFlow()
        sync.publishFlow(TrackingSnapshot.Flow.of(flow), claim)
        sync.refresh(client, claim)
        val elapsed = flow.elapsed()
        Outcome(
            when {
                !flow.isRunning -> "Nothing is running."
                elapsed == null -> "You're tracking ${flow.timeBucketName ?: "an unnamed bucket"}."
                else -> "You've been tracking ${flow.timeBucketName ?: "an unnamed bucket"} for ${DurationFormatter.compact(elapsed)}."
            },
            true,
        )
    }

    /**
     * One claim, taken with the client, covers the whole action: one that
     * finishes after a sign-out or a server switch writes nothing, and its 401
     * can't mark the next sign-in as refused.
     */
    private suspend fun run(body: suspend (ApiClient, TrackingSnapshotStore.Claim) -> Outcome): Outcome {
        val client = clientProvider() ?: return Outcome("Open TimeHex and sign in first.", false)
        val claim = sync.snapshots.claim()
        return try {
            body(client, claim)
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (error: ApiError) {
            if (error is ApiError.Unauthorized) sync.credentialRejected(claim)
            Outcome(error.userMessage, false)
        } catch (error: Exception) {
            Outcome("TimeHex couldn't complete that.", false)
        }
    }

    private fun failure(result: ActionResult<*>) =
        Outcome(result.message.ifEmpty { "TimeHex couldn't complete that." }, false)
}
