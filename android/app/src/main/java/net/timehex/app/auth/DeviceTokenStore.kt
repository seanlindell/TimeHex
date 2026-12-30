package net.timehex.app.auth

import android.content.Context
import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.core.content.edit
import kotlinx.serialization.Serializable
import net.timehex.app.api.TimeHexJson
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * The device token: the only credential the app keeps. `server` is the
 * credential scope of the server that minted it, so a token can never be sent
 * to a server it doesn't belong to.
 */
@Serializable
data class DeviceToken(val key: String, val apiKeyId: Int, val server: String?) {
    /**
     * Who the account data cached beside this token belongs to: the key's id on
     * its server. Not secret, and unique per sign-in, so a cache written for one
     * sign-in is never read back under another.
     */
    val owner: String get() = "${server.orEmpty()}#$apiKeyId"
}

interface DeviceTokenStoring {
    fun load(): DeviceToken?
    fun save(token: DeviceToken)
    fun clear()

    /** The token for `scope`, or null when the stored one belongs to another server. */
    fun token(scope: String): DeviceToken? = load()?.takeIf { it.server == scope }
}

class InMemoryDeviceTokenStore(private var token: DeviceToken? = null) : DeviceTokenStoring {
    override fun load() = token
    override fun save(token: DeviceToken) {
        this.token = token
    }

    override fun clear() {
        token = null
    }
}

/**
 * Stores the token encrypted with an AES-GCM key that never leaves the
 * Android Keystore. Backups are off for the whole app (see the manifest), and
 * a ciphertext restored onto another device couldn't be decrypted anyway: the
 * key stays behind, so that case reads as signed out.
 */
class KeystoreDeviceTokenStore(private val prefs: SharedPreferences) : DeviceTokenStoring {
    constructor(context: Context) : this(
        context.applicationContext.getSharedPreferences("timehex.credentials", Context.MODE_PRIVATE),
    )

    @Volatile private var cached: DeviceToken? = null

    @Volatile private var loaded = false

    @Synchronized
    override fun load(): DeviceToken? {
        if (loaded) return cached
        cached = prefs.getString(KEY, null)?.let(::decrypt)
        loaded = true
        return cached
    }

    @Synchronized
    override fun save(token: DeviceToken) {
        val plain = TimeHexJson.encodeToString(DeviceToken.serializer(), token)
        prefs.edit(commit = true) { putString(KEY, encrypt(plain)) }
        cached = token
        loaded = true
    }

    @Synchronized
    override fun clear() {
        prefs.edit(commit = true) { remove(KEY) }
        cached = null
        loaded = true
    }

    private fun secretKey(): SecretKey {
        val keyStore = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
        (keyStore.getKey(ALIAS, null) as? SecretKey)?.let { return it }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE)
        generator.init(
            KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build(),
        )
        return generator.generateKey()
    }

    private fun encrypt(plain: String): String {
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, secretKey())
        val sealed = cipher.doFinal(plain.toByteArray())
        return Base64.encodeToString(cipher.iv, Base64.NO_WRAP) + ":" + Base64.encodeToString(sealed, Base64.NO_WRAP)
    }

    private fun decrypt(stored: String): DeviceToken? = runCatching {
        val (iv, sealed) = stored.split(":", limit = 2).map { Base64.decode(it, Base64.NO_WRAP) }
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.DECRYPT_MODE, secretKey(), GCMParameterSpec(128, iv))
        TimeHexJson.decodeFromString(DeviceToken.serializer(), cipher.doFinal(sealed).decodeToString())
    }.getOrNull()

    private companion object {
        const val KEY = "deviceToken"
        const val ALIAS = "timehex.deviceToken"
        const val ANDROID_KEYSTORE = "AndroidKeyStore"
        const val TRANSFORMATION = "AES/GCM/NoPadding"
    }
}
