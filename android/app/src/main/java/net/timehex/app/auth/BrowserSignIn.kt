package net.timehex.app.auth

import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64

/** One in-memory attempt. Only the challenge and state leave the app before approval. */
internal class BrowserSignIn(baseUrl: String) {
    private val random = SecureRandom()
    private fun nonce() = encode(ByteArray(32).also(random::nextBytes))
    private fun encode(bytes: ByteArray) = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes)

    val verifier = nonce()
    private val state = nonce()
    private val challenge = encode(MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray()))
    val url = "${baseUrl.trimEnd('/')}/connect?native=android&challenge=$challenge&state=$state"

    // Match the complete fixed callback, rejecting alternate authorities, extra or duplicate fields.
    fun code(link: String): String? =
        Regex("""net\.timehex\.app://connect\?code=([A-Za-z0-9_-]{43})&state=$state""").matchEntire(link)?.groupValues?.get(1)
}
