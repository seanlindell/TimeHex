package net.timehex.app.api

import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.builtins.nullable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import net.timehex.app.model.ActionResult
import net.timehex.app.model.ApiKey
import net.timehex.app.model.AnyResponse
import net.timehex.app.model.AuthProviders
import net.timehex.app.model.Bucket
import net.timehex.app.model.BucketDeleteImpact
import net.timehex.app.model.CurrentFlow
import net.timehex.app.model.DayComposite
import net.timehex.app.model.DayPercentage
import net.timehex.app.model.DayRecord
import net.timehex.app.model.EditGoal
import net.timehex.app.model.Entry
import net.timehex.app.model.EntryEdit
import net.timehex.app.model.Epoch
import net.timehex.app.model.Goal
import net.timehex.app.model.GoalOverride
import net.timehex.app.model.GoalProgress
import net.timehex.app.model.GoalRange
import net.timehex.app.model.HourlyHeatmap
import net.timehex.app.model.LoginMethods
import net.timehex.app.model.NewApiKey
import net.timehex.app.model.SettingsChange
import net.timehex.app.model.SignupAvailability
import net.timehex.app.model.Tag
import net.timehex.app.model.TimezoneOption
import net.timehex.app.model.UserSettings
import net.timehex.app.model.UserTimezone
import java.time.Instant

// Typed accessors, grouped like `server/api/`, so no caller hand-writes a path.
// Request bodies are built as JSON objects so a field the server should keep
// as stored is *absent*, never `null` — the endpoints destructure the body and
// read both as `undefined`, but an explicit choice keeps the intent visible.

// MARK: Auth

suspend fun ApiClient.signupAvailability(): SignupAvailability =
    get("auth/signup", authenticated = false)

suspend fun ApiClient.authProviders(): AuthProviders = get("auth/providers", authenticated = false)

/** Supplying `deviceName` selects the native, CAPTCHA-free signup path. */
suspend fun ApiClient.signUp(
    username: String,
    email: String,
    password: String,
    timezone: String,
    deviceName: String,
): ActionResult<NewApiKey> = post(
    "auth/signup",
    buildJsonObject {
        put("username", username)
        put("email", email)
        put("password", password)
        put("retypePassword", password)
        put("timezone", timezone)
        put("deviceName", deviceName)
    },
    authenticated = false,
)

/** Exchanges credentials for a long-lived device token. */
suspend fun ApiClient.createDeviceToken(email: String, password: String, deviceName: String): ActionResult<NewApiKey> =
    post(
        "auth/token",
        buildJsonObject {
            put("email", email)
            put("password", password)
            put("deviceName", deviceName)
        },
        authenticated = false,
    )

suspend fun ApiClient.exchangeCode(code: String, verifier: String): ActionResult<NewApiKey> =
    post(
        "auth/clienttoken",
        buildJsonObject {
            put("code", code)
            put("codeVerifier", verifier)
        },
        authenticated = false,
    )

/** Revokes a device token by id. Used at sign-out. */
suspend fun ApiClient.deleteApiKey(id: Int) = postAction("user/deleteApiKey", buildJsonObject { put("id", id) })

suspend fun ApiClient.apiKeys(): List<ApiKey> = get("user/apikeys")

/** Sends a fresh verification email. User-facing failure copy is in `ResponseObject`. */
suspend fun ApiClient.startEmailVerification(): ActionResult<String> = post("email/startVerification")

/** Consumes the token from the email's `/verifyemail` link. */
suspend fun ApiClient.completeEmailVerification(token: String): ActionResult<AnyResponse> = getDecoded(
    "email/completeVerification",
    ActionResult.serializer(AnyResponse.serializer()),
    query = listOf("token" to token),
    retryPolicy = RetryPolicy.None,
    authenticated = false,
)

/** How the signed-in account can sign in, which decides what proof `deleteAccount` wants. */
suspend fun ApiClient.loginMethods(): LoginMethods = get("auth/methods")

/** Emails the code that confirms deleting an account with no password. `ResponseObject` says why nothing was sent. */
suspend fun ApiClient.startAccountDeletion(): ActionResult<String> = post("email/startAccountDeletion")

/** What confirms an account deletion: the password, or for an account without one a code sent to its email address. */
sealed interface AccountDeletionProof {
    data class Password(val value: String) : AccountDeletionProof
    data class EmailedCode(val value: String) : AccountDeletionProof
}

/**
 * Permanently deletes the account, everything in it and all of its device
 * tokens. `ResponseObject` is in words for the user: why it was refused, or
 * what a finished deletion leaves for them to do in their Apple Account.
 */
suspend fun ApiClient.deleteAccount(proof: AccountDeletionProof): ActionResult<String> = post(
    "user/deleteAccount",
    buildJsonObject {
        when (proof) {
            is AccountDeletionProof.Password -> put("password", proof.value)
            is AccountDeletionProof.EmailedCode -> put("token", proof.value)
        }
    },
)

// MARK: Buckets and tags

suspend fun ApiClient.buckets(): List<Bucket> = get("bucket/all")

suspend fun ApiClient.deletedBuckets(): List<Bucket> = get("bucket/alldeleted")

suspend fun ApiClient.tags(): List<Tag> = get("tag/all")

// MARK: Flow

suspend fun ApiClient.currentFlow(): CurrentFlow = get("flow/current")

/**
 * Starts a flow in `bucketId`. If one is running the server **banks it as an
 * entry first**, so this is both "start" and "switch".
 */
suspend fun ApiClient.startFlow(
    bucketId: Int,
    description: String? = null,
    tagIds: List<Int> = emptyList(),
    startTime: Instant? = null,
) = postAction("flow/new", flowBody(bucketId, description, tagIds, startTime, expectedFlowId = null))

/**
 * Rewrites the running flow in place; nothing is banked. `description` null
 * **clears** it; an empty `tagIds` leaves tags alone (`clearFlowTags` removes
 * them). With `expectedFlowId` the server refuses once that timer has stopped,
 * switched or split.
 */
suspend fun ApiClient.replaceFlow(
    bucketId: Int,
    description: String?,
    // Null leaves the flow's tags as they are; a list replaces them, an empty one clears them.
    tagIds: List<Int>?,
    startTime: Instant? = null,
    expectedFlowId: Int? = null,
) = postAction("flow/replace", flowBody(bucketId, description, tagIds, startTime, expectedFlowId))

private fun flowBody(
    bucketId: Int,
    description: String?,
    tagIds: List<Int>?,
    startTime: Instant?,
    expectedFlowId: Int?,
): JsonObject = buildJsonObject {
    put("timeBucketId", bucketId)
    description?.let { put("description", it) }
    startTime?.let { put("startTime", Epoch.seconds(it)) }
    tagIds?.let { put("newTags", ints(it)) }
    expectedFlowId?.let { put("expectedFlowId", it) }
}

/** Closes the running flow as an entry. With `expectedStartTime`, refused if another timer runs. */
suspend fun ApiClient.stopFlow(expectedStartTime: Long? = null) = postAction(
    "flow/stop",
    expectedStartTime?.let { buildJsonObject { put("expectedStartTime", it) } },
)

/** Banks everything before `splitPoint` and keeps the flow running. `bucketId` null keeps the bucket. */
suspend fun ApiClient.splitFlow(
    splitPoint: Instant,
    bucketId: Int? = null,
    description: String? = null,
    expectedStartTime: Long? = null,
) = postAction(
    "flow/split",
    buildJsonObject {
        put("splitTimestamp", Epoch.seconds(splitPoint))
        bucketId?.let { put("timeBucketId", it) }
        description?.let { put("description", it) }
        expectedStartTime?.let { put("expectedStartTime", it) }
    },
)

suspend fun ApiClient.addTagToFlow(tagId: Int) = postAction("flow/add-tag", buildJsonObject { put("tagId", tagId) })

suspend fun ApiClient.clearFlowTags() = postAction("flow/clear-tags")

// MARK: Entries

/** Today's completed entries in the account timezone. Never includes the running flow. */
suspend fun ApiClient.todayEntries(): List<Entry> = get("entry/today")

/** `ResponseObject` is the new entry's id. */
suspend fun ApiClient.createEntry(
    bucketId: Int,
    start: Instant,
    end: Instant,
    description: String? = null,
    tagIds: List<Int> = emptyList(),
): ActionResult<Int> = post(
    "entry/create",
    buildJsonObject {
        put("timeBucketId", bucketId)
        put("startTime", Epoch.seconds(start))
        put("endTime", Epoch.seconds(end))
        description?.let { put("description", it) }
        put("newTags", ints(tagIds))
    },
)

/** Writes only the fields `edit` carries, each with its `expected*` guard (#316). */
suspend fun ApiClient.editEntry(id: Int, edit: EntryEdit) = postAction(
    "entry/edit",
    buildJsonObject {
        put("id", id)
        edit.description?.let { change ->
            put("description", change.value)
            change.expected?.let { put("expectedDescription", it) }
        }
        edit.bucketId?.let { change ->
            put("timeBucketId", change.value)
            change.expected?.let { put("expectedTimeBucketId", it) }
        }
        edit.startTime?.let { change ->
            put("startTime", change.value)
            change.expected?.let { put("expectedStartTime", it) }
        }
        edit.endTime?.let { change ->
            put("endTime", change.value)
            change.expected?.let { put("expectedEndTime", it) }
        }
        edit.tagIds?.let { change ->
            put("newTags", ints(change.value))
            change.expected?.let { put("expectedTags", ints(it)) }
        }
    },
)

suspend fun ApiClient.deleteEntry(id: Int) = postAction("entry/delete", buildJsonObject { put("id", id) })

/** Replaces an entry with two meeting at `splitPoint`, both keeping bucket, description and tags. */
suspend fun ApiClient.splitEntry(id: Int, splitPoint: Instant) = postAction(
    "entry/split",
    buildJsonObject {
        put("id", id)
        put("splitTimestamp", Epoch.seconds(splitPoint))
    },
)

/** Entries for one `yyyy-MM-dd` day in the account timezone. */
suspend fun ApiClient.entries(day: String): List<Entry> = get("entry/summary", listOf("date" to day))

// MARK: Goals and reporting

/** Today's per-goal progress, **including** the running flow. */
suspend fun ApiClient.goalProgress(): List<GoalProgress> = get("goal/progress")

/** An unparseable date comes back as a bare `null`. */
suspend fun ApiClient.dayComposite(day: String): DayComposite? =
    getDecoded("composite/day", DayComposite.serializer().nullable, listOf("date" to day))

/** Today's overall completion — the web dashboard's Goal Progress circle. */
suspend fun ApiClient.todayPercentage(): Double = get<DayPercentage>("composite/percentage").percentage

/** One record per day from `start` to `end` inclusive, in order, with no dates. */
suspend fun ApiClient.dayRecords(start: String, end: String): List<DayRecord> =
    get("record/days", listOf("startDate" to start, "endDate" to end))

suspend fun ApiClient.hourlyHeatmap(start: String, end: String): HourlyHeatmap =
    get("entry/heatmap", listOf("startDate" to start, "endDate" to end))

// MARK: Settings and timezone

suspend fun ApiClient.settings(): UserSettings = get("user/settings")

/**
 * Changes one setting. Without `partial` the server also requires the email,
 * the timezone and the Entry Day Ownership. A refusal's `Message` is fit to show.
 */
suspend fun ApiClient.updateSettings(change: SettingsChange) = postAction(
    "user/settings",
    buildJsonObject {
        put("partial", true)
        when (change) {
            is SettingsChange.Username -> put("username", change.value)
            is SettingsChange.EntryOwnership -> put("entryFillType", change.value.value)
            is SettingsChange.Clock -> put("clockFormat", change.value.value)
        }
    },
)

suspend fun ApiClient.userTimezone(): UserTimezone? =
    getDecoded("user/timezone", UserTimezone.serializer().nullable)

suspend fun ApiClient.updateTimezone(name: String) =
    postAction("user/timezone", buildJsonObject { put("timezoneName", name) })

suspend fun ApiClient.timezoneOptions(): List<TimezoneOption> = get("utilities/timezones")

// MARK: Management

suspend fun ApiClient.bucket(id: Int): Bucket? = getDecoded("bucket/$id", Bucket.serializer().nullable)

suspend fun ApiClient.createBucket(name: String, code: String, color: String) =
    postAction("bucket/create", catalogBody(null, name, code, color))

/** A null field is left out and kept as stored, so pass only what changed (#316). */
suspend fun ApiClient.editBucket(id: Int, name: String? = null, code: String? = null, color: String? = null) =
    postAction("bucket/edit", catalogBody(id, name, code, color))

/** Soft delete: entries keep it, but no new flow can start in it. */
suspend fun ApiClient.deleteBucket(id: Int) = postAction("bucket/delete", idBody(id))

suspend fun ApiClient.restoreBucket(id: Int) = postAction("bucket/restore", idBody(id))

/** Erases a soft-deleted bucket and every entry logged against it. */
suspend fun ApiClient.permanentlyDeleteBucket(id: Int) = postAction("bucket/permanentdelete", idBody(id))

/** Null when the bucket isn't soft-deleted. */
suspend fun ApiClient.bucketDeleteImpact(id: Int): BucketDeleteImpact? =
    getDecoded("bucket/deleteimpact/$id", BucketDeleteImpact.serializer().nullable)

suspend fun ApiClient.createTag(name: String, code: String, color: String) =
    postAction("tag/create", catalogBody(null, name, code, color))

suspend fun ApiClient.editTag(id: Int, name: String? = null, code: String? = null, color: String? = null) =
    postAction("tag/edit", catalogBody(id, name, code, color))

/** Tags have no soft delete: it is removed from every entry and flow. */
suspend fun ApiClient.deleteTag(id: Int) = postAction("tag/delete", idBody(id))

/** Every goal with an open period. */
suspend fun ApiClient.goals(): List<Goal> = get("goal/all")

suspend fun ApiClient.goal(id: Int): EditGoal? = getDecoded("goal/$id", EditGoal.serializer().nullable)

suspend fun ApiClient.goalRanges(goalId: Int): List<GoalRange> =
    getDecoded("goal/ranges/$goalId", ListSerializer(GoalRange.serializer()))

/** Everything `goal/create` and `goal/edit` write: there is no partial goal update. */
data class GoalInput(
    val name: String,
    val code: String,
    val color: String,
    val weight: Double,
    val favorite: Boolean,
    val buckets: List<Int>,
    val goalRanges: List<GoalRange>,
)

suspend fun ApiClient.createGoal(input: GoalInput) = postAction("goal/create", goalBody(null, input))

/**
 * Saving a goal **ends the current version and writes a new one** with a new
 * id, so refetch rather than patching. A superseded id is refused.
 */
suspend fun ApiClient.editGoal(id: Int, input: GoalInput) = postAction("goal/edit", goalBody(id, input))

/** Ends the active period. Past days keep reporting against it. */
suspend fun ApiClient.deleteGoal(id: Int) = postAction("goal/delete", idBody(id))

suspend fun ApiClient.goalOverride(id: Int): GoalOverride? =
    getDecoded("goaloverride/$id", GoalOverride.serializer().nullable)

data class GoalOverrideInput(
    val timeGoalId: Int,
    /** `yyyy-MM-dd` in the account timezone. */
    val date: String,
    val minimum: Long?,
    val maximum: Long?,
    val reason: String,
)

/** The `goaloverride` endpoints put their user-facing refusal in `ResponseObject`, not `Message`. */
suspend fun ApiClient.createGoalOverride(input: GoalOverrideInput): ActionResult<String> =
    post("goaloverride/create", overrideBody(null, input))

suspend fun ApiClient.editGoalOverride(id: Int, input: GoalOverrideInput): ActionResult<String> =
    post("goaloverride/edit", overrideBody(id, input))

suspend fun ApiClient.deleteGoalOverride(id: Int): ActionResult<String> = post("goaloverride/delete", idBody(id))

// MARK: Bodies

private fun ints(values: List<Int>): JsonArray = buildJsonArray { values.forEach { add(JsonPrimitive(it)) } }

private fun idBody(id: Int) = buildJsonObject { put("id", id) }

private fun catalogBody(id: Int?, name: String?, code: String?, color: String?) = buildJsonObject {
    id?.let { put("id", it) }
    name?.let { put("name", it) }
    code?.let { put("code", it) }
    color?.let { put("color", it) }
}

private fun goalBody(id: Int?, input: GoalInput) = buildJsonObject {
    id?.let { put("id", it) }
    put("name", input.name)
    put("code", input.code)
    put("color", input.color)
    put("weight", input.weight)
    put("favorite", input.favorite)
    put("buckets", ints(input.buckets))
    put(
        "goalRanges",
        buildJsonArray {
            input.goalRanges.forEach { range ->
                add(
                    buildJsonObject {
                        put("Id", range.id)
                        put("TimeGoalId", range.timeGoalId)
                        put("Minimum", range.minimum?.let(::JsonPrimitive) ?: JsonNull)
                        put("Maximum", range.maximum?.let(::JsonPrimitive) ?: JsonNull)
                        put("TimeType", range.timeType.wire)
                    },
                )
            }
        },
    )
}

/** `minimum`/`maximum` sent as explicit nulls: "clear the bound" stays visible in a log. */
private fun overrideBody(id: Int?, input: GoalOverrideInput) = buildJsonObject {
    id?.let { put("id", it) }
    put("timeGoalId", input.timeGoalId)
    put("date", input.date)
    put("minimum", input.minimum?.let(::JsonPrimitive) ?: JsonNull)
    put("maximum", input.maximum?.let(::JsonPrimitive) ?: JsonNull)
    put("reason", input.reason)
}
