package net.timehex.app.api

import net.timehex.app.BuildConfig

/**
 * Which TimeHex server the app talks to. TimeHex is self-hostable, so this is
 * a user setting rather than a build constant, in release builds too. Debug
 * builds fall back to `http://10.0.2.2:3000` (the emulator's route to the
 * host's `pnpm dev`); release builds to `https://timehex.net`.
 */
sealed class ApiEnvironment {
    abstract val baseUrl: String

    /** What this build points at when nobody has chosen a server. */
    data object BuiltIn : ApiEnvironment() {
        override val baseUrl: String = BuildConfig.DEFAULT_SERVER
    }

    /** A self-hosted instance, a LAN address, a staging box. */
    data class Custom(override val baseUrl: String) : ApiEnvironment()

    /** The identity a device token is filed under: lower-cased, no trailing slash. */
    val credentialScope: String get() = baseUrl.lowercase().trimEnd('/')

    val isCustom: Boolean get() = this is Custom

    /** Host and port (and path) — what sign-in and Settings show as "the server". */
    val displayName: String get() = ServerAddress.displayName(baseUrl)

    val summary: String
        get() = when (this) {
            BuiltIn -> BuildConfig.DEFAULT_SERVER_SUMMARY
            is Custom -> "A TimeHex instance you run."
        }
}
