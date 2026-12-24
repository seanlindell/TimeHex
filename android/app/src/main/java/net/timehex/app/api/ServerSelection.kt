package net.timehex.app.api

import android.content.Context
import android.content.SharedPreferences
import androidx.core.content.edit

/**
 * Which server this install talks to. Shared by the app, the widgets, the
 * notification actions and the background refresh, so the server chosen in
 * the app is the one they all use. Storing nothing means "the build default".
 */
class ServerSelection(private val prefs: SharedPreferences) {
    constructor(context: Context) : this(SharedPrefs.app(context))

    val url: String?
        get() = prefs.getString(KEY, null)?.let { runCatching { ServerAddress.normalize(it) }.getOrNull() }

    val environment: ApiEnvironment
        get() = url?.let { ApiEnvironment.Custom(it) } ?: ApiEnvironment.BuiltIn

    /** Clears instead when `url` is the built-in default, so both spellings are one state. */
    fun select(url: String) {
        if (url == ApiEnvironment.BuiltIn.baseUrl) clear() else prefs.edit { putString(KEY, url) }
    }

    fun clear() = prefs.edit { remove(KEY) }

    private companion object {
        const val KEY = "timehex.serverBaseURL"
    }
}

object SharedPrefs {
    /** Non-secret app state: server choice, recents, snapshot, timezone cache. */
    fun app(context: Context): SharedPreferences =
        context.applicationContext.getSharedPreferences("timehex", Context.MODE_PRIVATE)
}
