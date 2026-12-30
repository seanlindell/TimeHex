package net.timehex.app.time

import android.content.SharedPreferences
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.edit
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.builtins.MapSerializer
import kotlinx.serialization.builtins.serializer
import kotlinx.serialization.json.Json
import net.timehex.app.api.ApiClient
import net.timehex.app.api.updateTimezone
import net.timehex.app.api.userTimezone
import net.timehex.app.model.TimezoneOption
import net.timehex.app.tracking.ActionOutcome
import net.timehex.app.tracking.outcome
import java.time.ZoneId

/**
 * The account-to-canonical IANA name table, shared with the server and the
 * web (`shared/utils/timezoneAliases.json`, bundled as an asset). Matching
 * through it keeps `Asia/Calcutta` and `Asia/Kolkata` from reading as a move.
 */
class TimezoneAliases(json: String) {
    private val aliases: Map<String, String> =
        Json.decodeFromString(MapSerializer(String.serializer(), String.serializer()), json)
            .entries.associate { (alias, name) -> alias.lowercase() to name.lowercase() }

    fun canonical(name: String): String = name.lowercase().let { aliases[it] ?: it }
}

/**
 * Source of truth for the timezone the app does day math in. Cached so a cold
 * launch renders "today" correctly before `user/timezone` comes back.
 */
class AccountTimeZoneStore(
    private val prefs: SharedPreferences,
    private val aliases: TimezoneAliases,
    private val deviceZone: () -> ZoneId = { ZoneId.systemDefault() },
) {
    /** IANA name from the server; null until the first fetch on a device that never synced. */
    var accountTimeZoneName: String? by mutableStateOf(prefs.getString(CACHED, null))
        private set
    var isPromptingForMismatch by mutableStateOf(false)
        private set

    /** The zone being saved, which Settings shows until the answer is in. */
    var updatingTo: String? by mutableStateOf(null)
        private set
    val isUpdating: Boolean get() = updatingTo != null

    private var revision = 0

    /**
     * Falls back to the device zone only when nothing is known, or when the
     * account's name is newer than this device's tzdata.
     */
    val zone: ZoneId
        get() = accountTimeZoneName?.let { runCatching { ZoneId.of(it) }.getOrNull() } ?: deviceZone()

    val dayBoundary: DayBoundary get() = DayBoundary(zone)

    val deviceTimeZoneName: String get() = deviceZone().id

    val hasMismatch: Boolean
        get() {
            val account = accountTimeZoneName ?: return false
            return aliases.canonical(account) != aliases.canonical(deviceTimeZoneName)
        }

    /**
     * Refreshes the cached zone and decides whether to prompt. Failures are
     * swallowed: this runs at launch and the cached value keeps working.
     */
    suspend fun refresh(client: ApiClient) {
        if (isUpdating) return
        val read = revision
        val timezone = try {
            client.userTimezone()
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            return
        }
        if (revision != read || isUpdating) return
        timezone?.timezoneName?.let(::setAccountTimeZone)
        evaluateMismatch()
    }

    /** Prompts when the zones differ and the user hasn't already declined this device zone. */
    fun evaluateMismatch() {
        if (!hasMismatch) {
            prefs.edit { remove(DISMISSED) }
            isPromptingForMismatch = false
            return
        }
        val dismissed = prefs.getString(DISMISSED, null)?.let(aliases::canonical)
        isPromptingForMismatch = dismissed != aliases.canonical(deviceTimeZoneName)
    }

    /** Accepts the prompt: points the account at the device's zone. */
    suspend fun adoptDeviceTimeZone(client: ApiClient): Boolean = update(deviceTimeZoneName, client).success

    /** Points the account at [name]. When it fails, the saved zone stays and the outcome's message says why. */
    suspend fun update(name: String, client: ApiClient): ActionOutcome {
        if (isUpdating) return ActionOutcome(false, UPDATE_FAILED)
        revision += 1
        val update = revision
        updatingTo = name
        try {
            var outcome = try {
                client.updateTimezone(name).outcome
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (error: Exception) {
                ActionOutcome.failure(error, UPDATE_FAILED)
            }
            // The answer was lost, but maybe the save wasn't.
            if (outcome.isUnconfirmed && storedName(client) == name) outcome = ActionOutcome.Ok
            if (!outcome.success) return outcome.copy(message = outcome.message.ifEmpty { UPDATE_FAILED })
            if (revision != update) return ActionOutcome(false, UPDATE_FAILED)
        } finally {
            updatingTo = null
        }
        setAccountTimeZone(name)
        if (hasMismatch) {
            // Picking another zone than the device's is an answer to the prompt too.
            dismissMismatch()
        } else {
            prefs.edit { remove(DISMISSED) }
            isPromptingForMismatch = false
        }
        return ActionOutcome.Ok
    }

    private suspend fun storedName(client: ApiClient): String? = try {
        client.userTimezone()?.timezoneName
    } catch (cancelled: CancellationException) {
        throw cancelled
    } catch (_: Exception) {
        null
    }

    /**
     * The zones to choose from: every one the server knows, each once. A zone
     * with several names is listed under its current one, or under the name the
     * account has saved. The website's list is made the same way.
     */
    fun selectable(options: List<TimezoneOption>): List<TimezoneOption> {
        val names = options.mapTo(HashSet()) { it.name.lowercase() }
        val current = accountTimeZoneName?.let(aliases::canonical)
        return options.filter { option ->
            val canonical = aliases.canonical(option.name)
            option.name == accountTimeZoneName ||
                (canonical != current && (canonical == option.name.lowercase() || canonical !in names))
        }
    }

    /** Closing the dialog alone carries no decision. */
    fun closePrompt() {
        isPromptingForMismatch = false
    }

    fun dismissMismatch() {
        prefs.edit { putString(DISMISSED, deviceTimeZoneName) }
        isPromptingForMismatch = false
    }

    private fun setAccountTimeZone(name: String) {
        accountTimeZoneName = name
        prefs.edit { putString(CACHED, name) }
    }

    /** Wiped at sign-out so the next account doesn't inherit these day boundaries. */
    fun clear() {
        revision += 1
        accountTimeZoneName = null
        isPromptingForMismatch = false
        prefs.edit {
            remove(CACHED)
            remove(DISMISSED)
        }
    }

    companion object {
        const val CACHED = "timehex.accountTimezone"
        const val DISMISSED = "timehex.dismissedTimezone"
        private const val UPDATE_FAILED = "Couldn't update timezone. Please try again."
    }
}
