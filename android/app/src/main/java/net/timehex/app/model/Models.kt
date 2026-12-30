package net.timehex.app.model

import kotlinx.serialization.KSerializer
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.descriptors.PrimitiveKind
import kotlinx.serialization.descriptors.PrimitiveSerialDescriptor
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.Encoder
import kotlinx.serialization.json.JsonDecoder
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import java.time.Instant

// Kotlin mirrors of the API's view and service models. Most members are
// PascalCase on the wire (`Id`, `TimeBucketId`); the reporting endpoints
// (the `composite` and `record` routes) predate that and use camelCase or snake_case.
// Every timestamp is epoch **seconds** as a Double (some are computed with
// Luxon and arrive fractional) except `ApiKey.CreatedAt`, which is
// milliseconds. See `Epoch`.

/**
 * Envelope every `POST /api/` endpoint returns. `success` is a *domain*
 * result: a refused action still arrives as HTTP 200 with `Success == false`.
 * `message` is developer-facing, except where noted at the call site.
 */
@Serializable
data class ActionResult<T>(
    @SerialName("Success") val success: Boolean = false,
    @SerialName("Message") val message: String = "",
    @SerialName("ResponseObject") val responseObject: T? = null,
) {
    /**
     * Rate limits come back as an ordinary refusal rather than HTTP 429, so
     * the message is the only way to tell throttling from bad credentials.
     */
    val isRateLimited: Boolean
        get() = !success && message.contains("rate limit exceeded", ignoreCase = true)
}

@Serializable
data class ApiKey(
    @SerialName("Id") val id: Int,
    @SerialName("Name") val name: String = "",
    @SerialName("Permission") val permission: String = "edit",
    /** Epoch milliseconds: the one timestamp written with `Date.now()`. */
    @SerialName("CreatedAt") val createdAt: Double = 0.0,
)

/** `auth/token`, `auth/signup`: the device token, returned exactly once. */
@Serializable
data class NewApiKey(
    @SerialName("Id") val id: Int,
    @SerialName("Key") val key: String,
)

@Serializable
data class Bucket(
    @SerialName("Id") val id: Int,
    @SerialName("Name") override val name: String,
    @SerialName("Code") override val code: String,
    @SerialName("Color") override val color: String = "",
    @SerialName("UserId") val userId: Int = 0,
    @SerialName("Deleted") val deleted: Boolean = false,
) : CatalogIdentity

/** What a permanent bucket delete would take with it. */
@Serializable
data class BucketDeleteImpact(
    @SerialName("EntryCount") val entryCount: Int = 0,
    /** A timer running on the bucket is erased with it, without saving an entry. */
    @SerialName("HasRunningTimer") val hasRunningTimer: Boolean = false,
)

@Serializable
data class Tag(
    @SerialName("Id") val id: Int,
    @SerialName("Name") override val name: String,
    @SerialName("Code") override val code: String,
    @SerialName("Color") override val color: String = "",
    @SerialName("UserId") val userId: Int = 0,
) : CatalogIdentity

/** A tag as embedded in an entry: no `UserId`. */
@Serializable
data class EntryTag(
    @SerialName("Id") val id: Int,
    @SerialName("Name") val name: String,
    @SerialName("Code") val code: String,
    @SerialName("Color") val color: String = "",
)

/** The fields a bucket or tag edit compares: what the two share. */
interface CatalogIdentity {
    val name: String
    val code: String
    val color: String
}

/**
 * `GET /api/flow/current`. Always an object: when nothing runs every field is
 * null and `isRunning` is false, so test `isRunning`, not `id`.
 */
@Serializable
data class CurrentFlow(
    @SerialName("Id") val id: Int? = null,
    @SerialName("StartTime") val startTime: Double? = null,
    @SerialName("Duration") val duration: Double? = null,
    @SerialName("Description") val description: String? = null,
    @SerialName("TimeBucketId") val timeBucketId: Int? = null,
    @SerialName("TimeBucketName") val timeBucketName: String? = null,
    @SerialName("TimeBucketCode") val timeBucketCode: String? = null,
    @SerialName("TimeBucketColor") val timeBucketColor: String? = null,
    @SerialName("IsRunning") val isRunning: Boolean = false,
    /** Tag ids only, unlike `Entry.tags`. */
    @SerialName("Tags") val tags: List<Int> = emptyList(),
) {
    val startInstant: Instant? get() = startTime?.let(Epoch::instant)

    /** Whole epoch seconds, what the server's `expectedStartTime` guards compare. */
    val startSeconds: Long? get() = startTime?.let { kotlin.math.floor(it).toLong() }

    /** Elapsed seconds against the device clock, so a view can tick without refetching. */
    fun elapsed(now: Instant = Instant.now()): Double? =
        startInstant?.let { (now.toEpochMilli() - it.toEpochMilli()) / 1000.0 }

    /**
     * The part of the elapsed seconds that belongs to the day `now` is in, which
     * began at `dayStart`: what that day would own if the timer stopped now.
     * Mirrors `ownedRunningFlow` in `entryOwnership.ts`. Zero when idle.
     */
    fun ownedElapsed(now: Instant, dayStart: Instant, fillType: EntryFillType): Double {
        val start = startInstant ?: return 0.0
        val ownedStart = when (fillType) {
            EntryFillType.EndTime -> start
            EntryFillType.StartTime -> if (start >= dayStart) start else now
            EntryFillType.SplitTime -> maxOf(start, dayStart)
        }
        return ((now.toEpochMilli() - ownedStart.toEpochMilli()) / 1000.0).coerceAtLeast(0.0)
    }

    companion object {
        val Idle = CurrentFlow()
    }
}

/**
 * A logged block joined with its bucket columns (`entry/today`, `entry/summary`).
 * The bucket columns are nullable: the join is a left join, so an entry whose
 * bucket was erased keeps its times and loses the rest.
 */
@Serializable
data class Entry(
    @SerialName("Id") val id: Int,
    @SerialName("StartTime") val startTime: Double,
    @SerialName("EndTime") val endTime: Double,
    @SerialName("OwnedStartTime") private val ownedStartRaw: Double? = null,
    @SerialName("OwnedEndTime") private val ownedEndRaw: Double? = null,
    @SerialName("OwnedStartZone") val ownedStartZone: String? = null,
    @SerialName("OwnedEndZone") val ownedEndZone: String? = null,
    @SerialName("Description") val description: String? = null,
    @SerialName("TimeBucketId") val timeBucketId: Int? = null,
    @SerialName("TimeBucketName") val timeBucketName: String? = null,
    @SerialName("TimeBucketCode") val timeBucketCode: String? = null,
    @SerialName("TimeBucketColor") val timeBucketColor: String? = null,
    @SerialName("Tags") val tags: List<EntryTag> = emptyList(),
) {
    /**
     * The part the requested day counts under the account's Entry Day
     * Ownership setting. Older servers don't send it; it then falls back to
     * the stored time. Display and totals only: edits use `startTime`/`endTime`.
     */
    val ownedStartTime: Double get() = ownedStartRaw ?: startTime
    val ownedEndTime: Double get() = ownedEndRaw ?: endTime

    val start: Instant get() = Epoch.instant(startTime)
    val end: Instant get() = Epoch.instant(endTime)
    val ownedStart: Instant get() = Epoch.instant(ownedStartTime)
    val ownedEnd: Instant get() = Epoch.instant(ownedEndTime)

    /** The stored entry's length: what a split divides. */
    val duration: Double get() = endTime - startTime

    /** What the requested day counts: what a day's list shows and totals. */
    val ownedDuration: Double get() = ownedEndTime - ownedStartTime
}

/** Where a goal stands. Unknown strings decode as `incomplete`. */
@Serializable(with = GoalStatusSerializer::class)
enum class GoalStatusValue(val wire: String) {
    Incomplete("incomplete"),
    Complete("complete"),
    Over("over"),
    Fail("fail"),
    ;

    val isMet: Boolean get() = this == Complete

    companion object {
        fun from(raw: String?): GoalStatusValue = entries.firstOrNull { it.wire == raw } ?: Incomplete
    }
}

object GoalStatusSerializer : KSerializer<GoalStatusValue> {
    override val descriptor = PrimitiveSerialDescriptor("GoalStatusValue", PrimitiveKind.STRING)
    override fun deserialize(decoder: Decoder) = GoalStatusValue.from(decoder.decodeString())
    override fun serialize(encoder: Encoder, value: GoalStatusValue) = encoder.encodeString(value.wire)
}

/**
 * A number that may arrive as a JSON string: Postgres `decimal` columns
 * serialize as strings, so `Goal.Weight` is `"1"` on `goal/all` and `1` on
 * `goal/[id]`.
 */
object FlexibleDoubleSerializer : KSerializer<Double> {
    override val descriptor = PrimitiveSerialDescriptor("FlexibleDouble", PrimitiveKind.DOUBLE)
    override fun deserialize(decoder: Decoder): Double {
        if (decoder is JsonDecoder) {
            val element = decoder.decodeJsonElement()
            return (element as? JsonPrimitive)?.let { it.doubleOrNull ?: it.content.toDoubleOrNull() } ?: 1.0
        }
        return decoder.decodeDouble()
    }

    override fun serialize(encoder: Encoder, value: Double) = encoder.encodeDouble(value)
}

/** Why a goal carries the web's `*`. An override wins over "added or updated". */
object GoalAsterisk {
    fun reason(overrideId: Int?, overrideReason: String?, addedUpdated: Boolean): String? = when {
        overrideId != null -> overrideReason ?: "Goal override"
        addedUpdated -> "Goal added or updated this day"
        else -> null
    }
}

/** Today's progress for one goal, *including* the running flow (`goal/progress`). */
@Serializable
data class GoalProgress(
    @SerialName("GoalId") val goalId: Int,
    @SerialName("Name") val name: String,
    @SerialName("Code") val code: String,
    @SerialName("Color") val color: String = "",
    @SerialName("Min") val min: Double? = null,
    @SerialName("Max") val max: Double? = null,
    @SerialName("Status") val status: GoalStatusValue = GoalStatusValue.Incomplete,
    @SerialName("Duration") val duration: Double = 0.0,
    @SerialName("FormattedDuration") val formattedDuration: String = "",
    @SerialName("OverrideId") val overrideId: Int? = null,
    @SerialName("OverrideReason") val overrideReason: String? = null,
    @SerialName("GoalAddedUpdated") val goalAddedUpdated: Boolean = false,
) {
    val fractionOfMinimum: Double? get() = fraction(duration, min)
    val asteriskReason: String? get() = GoalAsterisk.reason(overrideId, overrideReason, goalAddedUpdated)
}

internal fun fraction(duration: Double, min: Double?): Double? =
    if (min == null || min <= 0) null else (duration / min).coerceIn(0.0, 1.0)

@Serializable
data class Goal(
    @SerialName("Id") val id: Int,
    @SerialName("Name") val name: String,
    @SerialName("Code") val code: String,
    @SerialName("Color") val color: String = "",
    @SerialName("UserId") val userId: Int = 0,
    @SerialName("Favorite") val favorite: Boolean = false,
    @Serializable(with = FlexibleDoubleSerializer::class)
    @SerialName("Weight") val weight: Double = 1.0,
    @SerialName("Hash") val hash: String? = null,
)

/** Everything the goal form needs (`goal/[id]`). `buckets` may include soft-deleted ones. */
@Serializable
data class EditGoal(
    @SerialName("Id") val id: Int,
    @SerialName("Name") val name: String,
    @SerialName("Code") val code: String,
    @Serializable(with = FlexibleDoubleSerializer::class)
    @SerialName("Weight") val weight: Double = 1.0,
    @SerialName("Color") val color: String = "",
    @SerialName("UserId") val userId: Int = 0,
    @SerialName("Favorite") val favorite: Boolean = false,
    @SerialName("Buckets") val buckets: List<Int> = emptyList(),
)

/** Which days one of a goal's ranges applies to (`goal_time_type`). */
@Serializable
enum class GoalTimeType(val label: String) {
    @SerialName("all_days") AllDays("Goal"),
    @SerialName("monday") Monday("Monday"),
    @SerialName("tuesday") Tuesday("Tuesday"),
    @SerialName("wednesday") Wednesday("Wednesday"),
    @SerialName("thursday") Thursday("Thursday"),
    @SerialName("friday") Friday("Friday"),
    @SerialName("saturday") Saturday("Saturday"),
    @SerialName("sunday") Sunday("Sunday"),
    @SerialName("weekdays") Weekdays("Weekday Goal"),
    @SerialName("weekends") Weekends("Weekend Goal"),
    ;

    val wire: String
        get() = when (this) {
            AllDays -> "all_days"
            else -> name.lowercase()
        }

    /** The weekday/weekend group, used to carry bounds across a shape change. */
    val group: GoalTimeType
        get() = when (this) {
            Saturday, Sunday, Weekends -> Weekends
            Monday, Tuesday, Wednesday, Thursday, Friday, Weekdays -> Weekdays
            AllDays -> AllDays
        }

    companion object {
        val namedDays = listOf(Monday, Tuesday, Wednesday, Thursday, Friday, Saturday, Sunday)
    }
}

/** One min/max window of a goal. Bounds are whole seconds; both may be null. */
@Serializable
data class GoalRange(
    @SerialName("Id") val id: Int = 0,
    @SerialName("TimeGoalId") val timeGoalId: Int = 0,
    @SerialName("Minimum") val minimum: Long? = null,
    @SerialName("Maximum") val maximum: Long? = null,
    @SerialName("TimeType") val timeType: GoalTimeType = GoalTimeType.AllDays,
)

/** A one-day replacement for a goal's window. `date` is `yyyy-MM-dd` in the account zone. */
@Serializable
data class GoalOverride(
    @SerialName("Id") val id: Int,
    @SerialName("TimeGoalId") val timeGoalId: Int,
    @SerialName("Date") val date: String,
    @SerialName("Minimum") val minimum: Long? = null,
    @SerialName("Maximum") val maximum: Long? = null,
    @SerialName("Reason") val reason: String = "",
)

/** One day's report (`composite/day`), camelCase. Excludes the running flow. */
@Serializable
data class DayComposite(
    val entries: List<DayEntry> = emptyList(),
    val goalStatuses: List<DayGoalStatus> = emptyList(),
    val dayPercentage: Double = 0.0,
) {
    val trackedTotal: Double get() = entries.sumOf { it.duration }

    /**
     * Time per bucket, largest first. Entries whose bucket was erased collapse
     * into one "No bucket" slice; ties break by code so colours stay stable.
     */
    val bucketTotals: List<BucketSlice>
        get() {
            val totals = LinkedHashMap<Int?, BucketSlice>()
            for (entry in entries) {
                val key = entry.timeBucketId
                val slice = totals[key] ?: BucketSlice(
                    bucketId = key,
                    code = entry.timeBucketCode ?: "—",
                    name = entry.timeBucketName ?: "No bucket",
                    color = entry.timeBucketColor,
                    duration = 0.0,
                )
                totals[key] = slice.copy(duration = slice.duration + entry.duration)
            }
            return totals.values.sortedWith(
                compareByDescending<BucketSlice> { it.duration }.thenBy { it.code },
            )
        }

    companion object {
        val Empty = DayComposite()
    }
}

@Serializable
data class DayPercentage(val percentage: Double = 0.0)

data class BucketSlice(
    val bucketId: Int?,
    val code: String,
    val name: String,
    val color: String?,
    val duration: Double,
)

/** An entry as the reporting endpoints return it: snake_case and without tags. */
@Serializable
data class DayEntry(
    val id: Int,
    @SerialName("start_time") val startTime: Double,
    @SerialName("end_time") val endTime: Double,
    @SerialName("owned_start_time") private val ownedStartRaw: Double? = null,
    @SerialName("owned_end_time") private val ownedEndRaw: Double? = null,
    val description: String? = null,
    @SerialName("time_bucket_id") val timeBucketId: Int? = null,
    @SerialName("time_bucket_name") val timeBucketName: String? = null,
    @SerialName("time_bucket_code") val timeBucketCode: String? = null,
    @SerialName("time_bucket_color") val timeBucketColor: String? = null,
) {
    /** Seconds the day counts: the owned part, so a split entry isn't totalled twice. */
    val duration: Double get() = (ownedEndRaw ?: endTime) - (ownedStartRaw ?: startTime)
}

/** A goal's outcome for one day (`composite/day`). */
@Serializable
data class DayGoalStatus(
    val goalId: Int,
    val name: String = "",
    val code: String = "",
    val color: String = "",
    val min: Double? = null,
    val max: Double? = null,
    val status: GoalStatusValue = GoalStatusValue.Incomplete,
    val duration: Double = 0.0,
    val formattedDuration: String = "",
    val overrideId: Int? = null,
    val overrideReason: String? = null,
    val goalAddedUpdated: Boolean = false,
) {
    val fractionOfMinimum: Double? get() = fraction(duration, min)
    val asteriskReason: String? get() = GoalAsterisk.reason(overrideId, overrideReason, goalAddedUpdated)
}

/**
 * One calendar day's cached summary (`record/days`). It carries **no date**:
 * the response is one element per day in order. A null `totalPercentage` is a
 * day the server has nothing to say about.
 */
@Serializable
data class DayRecord(
    val totalPercentage: Double? = null,
    val goalStatuses: List<DayRecordGoal> = emptyList(),
) {
    val hasData: Boolean get() = totalPercentage != null
}

/** Every field lenient: cached and recalculated days return different supersets. */
@Serializable
data class DayRecordGoal(
    val goalId: Int? = null,
    val name: String? = null,
    val code: String? = null,
    val color: String? = null,
    val min: Double? = null,
    val max: Double? = null,
    val duration: Double = 0.0,
    val overrideId: Int? = null,
    val overrideReason: String? = null,
    val goalAddedUpdated: Boolean = false,
)

/** The bucket that ran most often in each hour of a range (`entry/heatmap`). */
@Serializable
data class HourlyHeatmap(
    @SerialName("Buckets") val buckets: List<HeatmapBucket> = emptyList(),
    /** `weekly[dayIndex][hour]`, dayIndex 0 = Sunday. */
    @SerialName("Weekly") val weekly: List<List<Int?>> = emptyList(),
    @SerialName("Combined") val combined: List<Int?> = emptyList(),
) {
    val hasData: Boolean get() = buckets.isNotEmpty() && combined.any { it != null }

    fun bucket(hour: Int, dayIndex: Int? = null): HeatmapBucket? {
        val id = if (dayIndex != null) {
            weekly.getOrNull(dayIndex)?.getOrNull(hour)
        } else {
            combined.getOrNull(hour)
        } ?: return null
        return buckets.firstOrNull { it.id == id }
    }
}

@Serializable
data class HeatmapBucket(
    @SerialName("Id") val id: Int,
    @SerialName("Name") val name: String = "",
    @SerialName("Color") val color: String = "",
)

@Serializable
data class SignupAvailability(
    /** Required, as on iOS: the server probe takes a body without it as "not TimeHex". */
    @SerialName("Enabled") val enabled: Boolean,
)

/** `auth/providers`, as far as the app cares: whether the server can send email. */
@Serializable
data class AuthProviders(
    @SerialName("Email") val email: Boolean = false,
    @SerialName("Google") val google: Boolean = false,
    @SerialName("NativeConnect") val nativeConnect: Boolean = false,
)

/** `GET /api/auth/methods`, as far as the app cares. */
@Serializable
data class LoginMethods(@SerialName("Password") val password: Boolean)

@Serializable
data class UserSettings(
    @SerialName("Username") val username: String = "",
    @SerialName("Email") val email: String = "",
    @SerialName("EmailVerified") val emailVerified: Boolean = false,
    @SerialName("TimezoneId") val timezoneId: Int? = null,
    /** An [EntryFillType] value; kept as text so an unknown one can't take the other settings down with it. */
    @SerialName("EntryFillType") val entryFillType: String? = null,
    @SerialName("GoalPercentageCalculationType") val goalPercentageCalculationType: String? = null,
    /**
     * Null on a server from before the setting existed (#374), which would
     * ignore a change to it and still report success. Show times as under
     * Automatic then, and don't offer the setting.
     */
    @SerialName("ClockFormat") val clockFormat: ClockFormat? = null,
)

/** One setting the app can change, as `POST /api/user/settings` takes it. */
sealed interface SettingsChange {
    data class Username(val value: String) : SettingsChange
    data class EntryOwnership(val value: EntryFillType) : SettingsChange
    data class Clock(val value: ClockFormat) : SettingsChange
}

fun UserSettings.applying(change: SettingsChange): UserSettings = when (change) {
    is SettingsChange.Username -> copy(username = change.value)
    is SettingsChange.EntryOwnership -> copy(entryFillType = change.value.value)
    is SettingsChange.Clock -> copy(clockFormat = change.value)
}

/** One row of the timezone table, `GET /api/utilities/timezones`. */
@Serializable
data class TimezoneOption(
    @SerialName("Id") val id: Int,
    @SerialName("Name") val name: String,
)

/** Which day an entry that crosses midnight counts towards: the account's "Entry Day Ownership", in the website's wording. */
enum class EntryFillType(val value: String, val label: String) {
    EndTime("end_time", "The day the entry ends during"),
    StartTime("start_time", "The day the entry starts during"),
    SplitTime("split_time", "Split the entry across the days"),
    ;

    companion object {
        /** Null for a missing value, or one newer than this version of the app. */
        fun known(value: String?): EntryFillType? = entries.firstOrNull { it.value == value }

        /** The server's default for a missing value, or one newer than this version of the app. */
        fun of(value: String?): EntryFillType = known(value) ?: EndTime
    }
}

/**
 * The clock an account writes times of day with, as `shared/utils/clockFormat.ts`:
 * its own choice, or the device's.
 */
@Serializable(with = ClockFormatSerializer::class)
enum class ClockFormat(val value: String, val label: String) {
    Automatic("automatic", "Automatic"),
    TwelveHour("12_hour", "12-hour (3:05 PM)"),
    TwentyFourHour("24_hour", "24-hour (15:05)"),
    ;

    fun is24Hour(deviceIs24Hour: Boolean): Boolean = when (this) {
        Automatic -> deviceIs24Hour
        TwelveHour -> false
        TwentyFourHour -> true
    }

    companion object {
        /** Automatic for a missing value, or one newer than this version of the app. */
        fun of(value: String?): ClockFormat = entries.firstOrNull { it.value == value } ?: Automatic
    }
}

/** Never throws, so a clock this version doesn't know can't take the other settings down with it. */
object ClockFormatSerializer : KSerializer<ClockFormat> {
    override val descriptor = PrimitiveSerialDescriptor("ClockFormat", PrimitiveKind.STRING)

    override fun deserialize(decoder: Decoder): ClockFormat {
        val element = (decoder as JsonDecoder).decodeJsonElement()
        return ClockFormat.of((element as? JsonPrimitive)?.contentOrNull)
    }

    override fun serialize(encoder: Encoder, value: ClockFormat) = encoder.encodeString(value.value)
}

@Serializable
data class UserTimezone(
    @SerialName("TimezoneId") val timezoneId: Int? = null,
    @SerialName("TimezoneName") val timezoneName: String? = null,
)

/** Raw JSON, for endpoints whose `ResponseObject` the app ignores. */
typealias AnyResponse = JsonElement
