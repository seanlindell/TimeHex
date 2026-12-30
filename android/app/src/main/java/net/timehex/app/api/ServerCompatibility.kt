package net.timehex.app.api

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/**
 * The app's side of the version check. The server's side, and the rules for
 * both, are at the top of `shared/api/changelog.ts`; read them before changing
 * either number.
 */
object AppApiVersion {
    /**
     * The newest API version this app was written against. Raise it once the
     * app has stopped using everything deprecated up to that version: a server
     * that has removed those things goes by this number.
     */
    const val BUILT_FOR = 7

    /**
     * The oldest server this app still works with. Raise it only when the app
     * can't do without something a later version added.
     *
     * 1, because the app counts on the server to check what it sends with an
     * edit (`expectedTags`, `expectedFlowId`, …). A server from before
     * versioning may ignore those and overwrite another device's change.
     * What later versions added and the app reads (`ClockFormat`, `NativeConnect`)
     * it does without.
     */
    const val OLDEST_SERVER = 1
}

/** `GET /api/version`: the two numbers a server publishes. */
@Serializable
data class ServerVersion(
    @SerialName("ApiVersion") val version: Int,
    /** The oldest version an app may have been built for and still work there. */
    @SerialName("MinimumClientApiVersion") val minimumClient: Int,
) {
    /** Why this app and that server don't fit, or null when they do. */
    val mismatch: VersionMismatch?
        get() = when {
            AppApiVersion.BUILT_FOR < minimumClient -> VersionMismatch.AppTooOld
            version < AppApiVersion.OLDEST_SERVER -> VersionMismatch.ServerTooOld(version)
            else -> null
        }

    companion object {
        /** A TimeHex server without the endpoint. */
        val BeforeVersioning = ServerVersion(version = 0, minimumClient = 0)
    }
}

sealed interface VersionMismatch {
    val title: String

    fun message(server: String): String

    data class ServerTooOld(val version: Int) : VersionMismatch {
        override val title get() = "This server needs an update"

        override fun message(server: String): String {
            val has = if (version == 0) "is older than that" else "has version $version"
            return "This app needs a TimeHex server with API version ${AppApiVersion.OLDEST_SERVER} or later, " +
                "and $server $has. Whoever runs it needs to update it."
        }
    }

    data object AppTooOld : VersionMismatch {
        override val title get() = "Update TimeHex"

        override fun message(server: String) =
            "$server no longer works with this version of the app. Update TimeHex from Google Play."
    }
}

/**
 * The server's API version.
 *
 * Throws when it can't be told, which callers treat as no answer at all: a
 * check that failed never keeps anyone out of the app.
 */
suspend fun ApiClient.serverVersion(): ServerVersion = try {
    get("version", retryPolicy = RetryPolicy.None, authenticated = false)
} catch (error: ApiError.Http) {
    if (error.status != 404) throw error
    // A server from before versioning, or a proxy whose TimeHex is restarting.
    // Only the first also answers this.
    signupAvailability()
    ServerVersion.BeforeVersioning
}
