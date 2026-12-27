package net.timehex.app.auth

import android.content.Context
import android.os.Build
import android.provider.Settings
import net.timehex.app.api.ApiEnvironment
import net.timehex.app.api.RedirectGuard
import net.timehex.app.api.ServerAddress
import java.net.URI

object SignupValidation {
    private val emailPattern = Regex("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$")

    /**
     * Mirrors `shared/utils/password.ts` (8–1,024 characters) and the web form.
     * Like the server, it counts code points, so an emoji is one character.
     */
    fun error(username: String, email: String, password: String, passwordConfirmation: String): String? = when {
        username.isEmpty() -> "Enter your name."
        !emailPattern.matches(email) -> "Enter a valid email address."
        password.codePointCount(0, password.length) < 8 -> "Use at least 8 characters for your password."
        password.codePointCount(0, password.length) > 1024 -> "Use at most 1,024 characters for your password."
        password != passwordConfirmation -> "Passwords don't match."
        else -> null
    }
}

/**
 * Pulls the verification token out of what the user hands the app: the
 * `/verifyemail?token=…` link (opened or pasted), or the bare token.
 */
object EmailVerificationLink {
    fun token(input: String): String? {
        val trimmed = input.trim()
        if (trimmed.isEmpty()) return null
        val uri = runCatching { URI(trimmed) }.getOrNull()
        if (uri != null) {
            val token = uri.rawQuery?.split("&")
                ?.map { it.split("=", limit = 2) }
                ?.firstOrNull { it.firstOrNull() == "token" }
                ?.getOrNull(1)
                ?.let { java.net.URLDecoder.decode(it, "UTF-8") }
            if (!token.isNullOrEmpty()) return token
            // A link without a token carries nothing useful; don't post the whole link as one.
            if (uri.scheme != null || uri.host != null) return null
        }
        return trimmed
    }

    /** Whether `link` came from the server at `environment`: same scheme, host and port. */
    fun isFrom(environment: ApiEnvironment, link: String): Boolean =
        RedirectGuard.isSameOrigin(environment.baseUrl, link)

    fun foreignLinkMessage(link: String, current: ApiEnvironment): String {
        val uri = runCatching { URI(link) }.getOrNull()
        val origin = uri?.let { URI(it.scheme, null, it.host, it.port, null, null, null).toString() } ?: link
        val server = ServerAddress.displayName(origin)
        return "That verification link is for $server, but TimeHex is connected to ${current.displayName}. " +
            "Switch servers to verify it."
    }
}

/** The label a minted device token is filed under in the account's API-key list. */
object DeviceName {
    fun current(context: Context): String {
        val named = runCatching {
            Settings.Global.getString(context.contentResolver, Settings.Global.DEVICE_NAME)
        }.getOrNull()?.trim()
        if (!named.isNullOrEmpty()) return named
        val model = listOf(Build.MANUFACTURER, Build.MODEL).filterNotNull()
            .joinToString(" ") { it.replaceFirstChar(Char::uppercaseChar) }.trim()
        return model.ifEmpty { "Android device" }
    }
}
