package net.timehex.app.time

import android.content.SharedPreferences
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.edit
import kotlinx.coroutines.CancellationException
import net.timehex.app.api.ApiClient
import net.timehex.app.api.settings
import net.timehex.app.model.ClockFormat
import net.timehex.app.model.EntryFillType
import net.timehex.app.model.UserSettings

/**
 * Source of truth for the clock the signed-in account shows times with
 * (#356), and for which day it counts an entry that crosses midnight towards
 * (#369). Cached, like the account's timezone, so a cold launch or an offline
 * one already draws times the way the account asked for.
 */
class AccountClockStore(private val prefs: SharedPreferences) {
    var format: ClockFormat by mutableStateOf(ClockFormat.of(prefs.getString(CACHED, null)))
        private set

    /** The account's "Entry Day Ownership"; the server's default until read. */
    var entryFillType: EntryFillType by mutableStateOf(EntryFillType.of(prefs.getString(CACHED_FILL_TYPE, null)))
        private set

    /** Numbers the reads, so one overtaken by a later read can't put back an older answer. */
    private var lastStarted = 0
    private var lastApplied = 0

    /**
     * Re-reads the account's settings and takes the clock and the day
     * ownership from them. Returns them for a caller that needs the rest, or
     * null when the read failed, in which case the last known ones stay.
     */
    suspend fun refresh(client: ApiClient): UserSettings? {
        lastStarted += 1
        val read = lastStarted
        val settings = try {
            client.settings()
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            return null
        }
        if (read > lastApplied) {
            lastApplied = read
            format = settings.clockFormat
            entryFillType = EntryFillType.of(settings.entryFillType)
            prefs.edit {
                putString(CACHED, settings.clockFormat.value)
                putString(CACHED_FILL_TYPE, entryFillType.value)
            }
        }
        return settings
    }

    /**
     * Wiped at sign-out so the next account doesn't inherit this one's settings,
     * not even from a read still on its way.
     */
    fun clear() {
        lastApplied = lastStarted
        format = ClockFormat.Automatic
        entryFillType = EntryFillType.EndTime
        prefs.edit {
            remove(CACHED)
            remove(CACHED_FILL_TYPE)
        }
    }

    private companion object {
        const val CACHED = "timehex.clockFormat"
        const val CACHED_FILL_TYPE = "timehex.entryFillType"
    }
}
