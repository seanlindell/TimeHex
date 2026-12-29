package net.timehex.app

import android.content.SharedPreferences
import net.timehex.app.api.HttpRequest
import net.timehex.app.api.HttpResponse
import net.timehex.app.api.HttpTransport
import java.io.IOException

/** An in-memory `SharedPreferences`, enough for the stores that keep state there. */
class FakeSharedPreferences : SharedPreferences {
    private val values = HashMap<String, Any?>()

    override fun getAll(): Map<String, *> = HashMap(values)
    override fun getString(key: String, defValue: String?) = values[key] as String? ?: defValue
    override fun getStringSet(key: String, defValues: Set<String>?): Set<String>? {
        @Suppress("UNCHECKED_CAST")
        return values[key] as Set<String>? ?: defValues
    }
    override fun getInt(key: String, defValue: Int) = values[key] as Int? ?: defValue
    override fun getLong(key: String, defValue: Long) = values[key] as Long? ?: defValue
    override fun getFloat(key: String, defValue: Float) = values[key] as Float? ?: defValue
    override fun getBoolean(key: String, defValue: Boolean) = values[key] as Boolean? ?: defValue
    override fun contains(key: String) = key in values
    override fun registerOnSharedPreferenceChangeListener(listener: SharedPreferences.OnSharedPreferenceChangeListener?) = Unit
    override fun unregisterOnSharedPreferenceChangeListener(listener: SharedPreferences.OnSharedPreferenceChangeListener?) = Unit

    override fun edit(): SharedPreferences.Editor = object : SharedPreferences.Editor {
        private val pending = HashMap<String, Any?>()
        private val removed = HashSet<String>()
        private var clearAll = false

        override fun putString(key: String, value: String?) = apply { pending[key] = value }
        override fun putStringSet(key: String, values: Set<String>?) = apply { pending[key] = values }
        override fun putInt(key: String, value: Int) = apply { pending[key] = value }
        override fun putLong(key: String, value: Long) = apply { pending[key] = value }
        override fun putFloat(key: String, value: Float) = apply { pending[key] = value }
        override fun putBoolean(key: String, value: Boolean) = apply { pending[key] = value }
        override fun remove(key: String) = apply { removed += key }
        override fun clear() = apply { clearAll = true }
        override fun commit(): Boolean {
            apply()
            return true
        }
        override fun apply() {
            if (clearAll) values.clear()
            removed.forEach(values::remove)
            pending.forEach { (key, value) -> if (value == null) values.remove(key) else values[key] = value }
        }
    }
}

/**
 * Answers requests by path (the part after `/api/`), recording every request.
 * A route with no answer fails as an unreachable server would.
 */
class FakeTransport : HttpTransport {
    val requests = mutableListOf<HttpRequest>()
    private val routes = HashMap<String, ArrayDeque<HttpResponse>>()

    fun respond(path: String, json: String, status: Int = 200) {
        routes.getOrPut(path) { ArrayDeque() }.addLast(HttpResponse(status, json.toByteArray()))
    }

    fun requests(path: String) = requests.filter { it.path == path }

    override suspend fun execute(request: HttpRequest): HttpResponse {
        requests += request
        val queue = routes[request.path] ?: throw IOException("No route for ${request.path}")
        // The last answer repeats, so one stub covers every call.
        return if (queue.size > 1) queue.removeFirst() else queue.first()
    }
}

val HttpRequest.path: String get() = url.substringAfter("/api/").substringBefore("?")

val HttpRequest.bodyText: String? get() = body?.decodeToString()
