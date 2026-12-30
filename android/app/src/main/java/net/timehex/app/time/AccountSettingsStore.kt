package net.timehex.app.time

import android.content.SharedPreferences
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.edit
import kotlinx.coroutines.CancellationException
import net.timehex.app.api.ApiClient
import net.timehex.app.api.settings
import net.timehex.app.api.updateSettings
import net.timehex.app.model.ClockFormat
import net.timehex.app.model.EntryFillType
import net.timehex.app.model.SettingsChange
import net.timehex.app.model.UserSettings
import net.timehex.app.model.applying
import net.timehex.app.tracking.ActionOutcome
import net.timehex.app.tracking.outcome

/**
 * Source of truth for the signed-in account's settings: the clock it shows
 * times with (#356), and the ones the Settings tab can change (#384). The
 * timezone has a store of its own, [AccountTimeZoneStore].
 *
 * The clock and the day ownership are cached, like the account's timezone, so
 * a cold launch or an offline one already draws times, and counts today, the
 * way the account asked for.
 */
class AccountSettingsStore(private val prefs: SharedPreferences) {
    /** The clock to draw times with. The device's until the account's is known. */
    var clockFormat: ClockFormat by mutableStateOf(ClockFormat.of(prefs.getString(CACHED_CLOCK, null)))
        private set

    /**
     * Which day an entry that crosses midnight counts towards (#369). The
     * server's default until the account's is known.
     */
    var entryFillType: EntryFillType by mutableStateOf(EntryFillType.of(prefs.getString(CACHED_FILL_TYPE, null)))
        private set

    /** As the server last had them; null until a read has succeeded. */
    var settings: UserSettings? by mutableStateOf(null)
        private set

    /** The latest read failed, so with no [settings] there is nothing to wait for. */
    var lastReadFailed by mutableStateOf(false)
        private set

    /** The change being saved. One at a time, so an answer can't land on top of a later choice. */
    var saving: SettingsChange? by mutableStateOf(null)
        private set

    /**
     * What the controls show: the stored settings, with the change being saved
     * already made. A failed or refused save goes back by itself.
     */
    val shown: UserSettings? get() = saving?.let { settings?.applying(it) } ?: settings

    /** Numbers the reads, so one overtaken by a later read or by a save can't put back an older answer. */
    private var lastStarted = 0
    private var lastApplied = 0

    /** Counts the sign-outs, so a save that outlives one is not applied to the next account. */
    private var account = 0

    /**
     * Re-reads the account's settings. Returns them, or null when the read
     * failed, in which case the last known ones stay.
     */
    suspend fun refresh(client: ApiClient): UserSettings? {
        lastStarted += 1
        val read = lastStarted
        lastReadFailed = false
        val loaded = try {
            client.settings()
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            if (read == lastStarted) lastReadFailed = true
            return null
        }
        if (read > lastApplied) {
            lastApplied = read
            apply(loaded)
        }
        return loaded
    }

    /**
     * Saves one setting and leaves the others as the server has them. When it
     * fails, [settings] still holds the stored value and the outcome's message
     * says why.
     */
    suspend fun save(change: SettingsChange, client: ApiClient): ActionOutcome {
        if (saving != null) return ActionOutcome(false, SAVE_FAILED)
        val account = account
        saving = change
        try {
            var outcome = try {
                client.updateSettings(change).outcome
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (error: Exception) {
                ActionOutcome.failure(error, SAVE_FAILED)
            }
            if (account != this.account) return outcome
            if (outcome.success) {
                // Overtakes every read under way: it may have been answered before the save.
                lastStarted += 1
                lastApplied = lastStarted
                settings?.let { apply(it.applying(change)) }
            } else if (outcome.isUnconfirmed && refresh(client).let { it != null && it == it.applying(change) }) {
                // The answer was lost, but the save wasn't.
                outcome = ActionOutcome.Ok
            }
            return if (outcome.success || outcome.message.isNotEmpty()) outcome else outcome.copy(message = SAVE_FAILED)
        } finally {
            if (account == this.account) saving = null
        }
    }

    /** The address was just confirmed in this app. */
    fun markEmailVerified() {
        settings = settings?.copy(emailVerified = true)
    }

    /**
     * Wiped at sign-out so the next account doesn't inherit this one's
     * settings, not even from a read or a save still on its way.
     */
    fun clear() {
        account += 1
        lastApplied = lastStarted
        saving = null
        settings = null
        lastReadFailed = false
        clockFormat = ClockFormat.Automatic
        entryFillType = EntryFillType.EndTime
        prefs.edit {
            remove(CACHED_CLOCK)
            remove(CACHED_FILL_TYPE)
        }
    }

    private fun apply(new: UserSettings) {
        settings = new
        clockFormat = new.clockFormat ?: ClockFormat.Automatic
        entryFillType = EntryFillType.of(new.entryFillType)
        prefs.edit {
            putString(CACHED_CLOCK, clockFormat.value)
            putString(CACHED_FILL_TYPE, entryFillType.value)
        }
    }

    private companion object {
        const val CACHED_CLOCK = "timehex.clockFormat"
        const val CACHED_FILL_TYPE = "timehex.entryFillType"
        const val SAVE_FAILED = "Couldn't save this setting. Please try again."
    }
}
