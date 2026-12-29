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
    var isUpdating by mutableStateOf(false)
        private set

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
    suspend fun adoptDeviceTimeZone(client: ApiClient): Boolean {
        if (isUpdating) return false
        revision += 1
        val update = revision
        val device = deviceTimeZoneName
        isUpdating = true
        try {
            val result = client.updateTimezone(device)
            if (!result.success || revision != update) return false
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            return false
        } finally {
            isUpdating = false
        }
        setAccountTimeZone(device)
        prefs.edit { remove(DISMISSED) }
        isPromptingForMismatch = false
        return true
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
    }
}
