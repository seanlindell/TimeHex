package net.timehex.app.api

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.serialization.DeserializationStrategy
import kotlinx.serialization.KSerializer
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.serializer
import net.timehex.app.model.ActionResult
import net.timehex.app.model.Epoch
import java.io.IOException
import java.net.ConnectException
import java.net.NoRouteToHostException
import java.net.SocketException
import java.net.SocketTimeoutException
import java.net.URLEncoder
import java.net.UnknownHostException
import javax.net.ssl.SSLException
import javax.net.ssl.SSLHandshakeException
import javax.net.ssl.SSLPeerUnverifiedException

/** Lenient on purpose: the server adds fields, and some columns arrive as strings. */
val TimeHexJson = Json {
    ignoreUnknownKeys = true
    explicitNulls = false
    coerceInputValues = true
    isLenient = true
}

/**
 * Retries for transient failures, applied **only to GETs**: every mutating
 * endpoint is non-idempotent, so a blind retry of `flow/new` or `entry/create`
 * could silently duplicate a record.
 */
data class RetryPolicy(val maxRetries: Int, val baseDelayMs: Long) {
    companion object {
        val Default = RetryPolicy(maxRetries = 2, baseDelayMs = 400)
        val None = RetryPolicy(maxRetries = 0, baseDelayMs = 0)
    }
}

/**
 * Thin wrapper over the TimeHex REST API: builds the URL, attaches the raw
 * device token as `Authorization` (no "Bearer"), maps failures onto
 * `ApiError`, and decodes. Business logic belongs to the callers.
 */
class ApiClient(
    val environment: ApiEnvironment,
    private val transport: HttpTransport = UrlConnectionTransport(),
    private val retryPolicy: RetryPolicy = RetryPolicy.Default,
    /** Classifies an unreachable host as offline when the device has no network. */
    private val isOnline: () -> Boolean = { true },
    private val tokenProvider: () -> String? = { null },
    /** Handed the token the rejected request carried, so a 401 about an old key can be ignored. */
    private val onUnauthorized: suspend (rejectedToken: String) -> Unit = {},
) {
    /**
     * GET a JSON body. GET endpoints answer bad parameters with `null` or `[]`
     * and HTTP 200, so decode into a nullable type when "not found" matters.
     */
    suspend fun <T> getDecoded(
        path: String,
        deserializer: DeserializationStrategy<T>,
        query: List<Pair<String, String>> = emptyList(),
        retryPolicy: RetryPolicy? = null,
        authenticated: Boolean = true,
    ): T {
        val request = makeRequest(path, "GET", query, null, authenticated)
        return send(request, path, deserializer, retryPolicy ?: this.retryPolicy)
    }

    /** POST and decode the `ActionResult` envelope. Not throwing is not success. */
    suspend fun <T> postDecoded(
        path: String,
        responseSerializer: KSerializer<T>,
        body: JsonObject? = null,
        authenticated: Boolean = true,
    ): ActionResult<T> {
        val bytes = body?.let { TimeHexJson.encodeToString(JsonObject.serializer(), it).toByteArray() }
        val request = makeRequest(path, "POST", emptyList(), bytes, authenticated)
        return send(request, path, ActionResult.serializer(responseSerializer), RetryPolicy.None)
    }

    suspend inline fun <reified T> get(
        path: String,
        query: List<Pair<String, String>> = emptyList(),
        retryPolicy: RetryPolicy? = null,
        authenticated: Boolean = true,
    ): T = getDecoded(path, serializer<T>(), query, retryPolicy, authenticated)

    suspend inline fun <reified T> post(
        path: String,
        body: JsonObject? = null,
        authenticated: Boolean = true,
    ): ActionResult<T> = postDecoded(path, serializer<T>(), body, authenticated)

    /** A POST whose `ResponseObject` the caller doesn't read. */
    suspend fun postAction(path: String, body: JsonObject? = null, authenticated: Boolean = true) =
        postDecoded(path, JsonElement.serializer(), body, authenticated)

    // Plumbing

    /**
     * `authenticated` is false for the routes that work without an account.
     * Sending the token there would hand a long-lived credential to a route
     * that never asked for it.
     */
    private fun makeRequest(
        path: String,
        method: String,
        query: List<Pair<String, String>>,
        body: ByteArray?,
        authenticated: Boolean,
    ): HttpRequest {
        val trimmed = path.removePrefix("/")
        val base = environment.baseUrl.trimEnd('/')
        val queryString = if (query.isEmpty()) {
            ""
        } else {
            "?" + query.joinToString("&") { (name, value) -> "${encode(name)}=${encode(value)}" }
        }
        val headers = linkedMapOf("Accept" to "application/json")
        if (authenticated) {
            tokenProvider()?.let { headers["Authorization"] = it }
        }
        if (body != null) {
            headers["Content-Type"] = "application/json"
        }
        return HttpRequest("$base/api/$trimmed$queryString", method, headers, body)
    }

    private fun encode(value: String) = URLEncoder.encode(value, "UTF-8").replace("+", "%20")

    private suspend fun <T> send(
        request: HttpRequest,
        path: String,
        deserializer: DeserializationStrategy<T>,
        retryPolicy: RetryPolicy,
    ): T {
        var attempt = 0
        while (true) {
            try {
                val body = perform(request)
                return decode(body, path, deserializer)
            } catch (error: ApiError) {
                if (!error.isTransient || attempt >= retryPolicy.maxRetries) throw error
                // Exponential backoff: 400ms, 800ms… A cancelled caller ends
                // here with CancellationException rather than retrying.
                val wait = retryPolicy.baseDelayMs * (1L shl attempt)
                if (wait > 0) delay(wait)
                attempt += 1
            }
        }
    }

    private suspend fun perform(request: HttpRequest): ByteArray {
        val response = try {
            transport.execute(request)
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (error: IOException) {
            throw ApiError.Transport(classify(error))
        } catch (error: IllegalArgumentException) {
            throw ApiError.InvalidUrl(request.url)
        }

        return when (response.status) {
            in 200..299 -> response.body
            401 -> {
                // Only a request that carried a token can have had it rejected.
                request.headers["Authorization"]?.let { onUnauthorized(it) }
                throw ApiError.Unauthorized
            }
            403 -> throw forbiddenError(response.body)
            else -> throw ApiError.Http(response.status, response.body.decodeToString())
        }
    }

    private fun classify(error: IOException): TransportFailure {
        val failure = when (error) {
            is SocketTimeoutException -> TransportFailure.TimedOut
            is UnknownHostException -> TransportFailure.CannotFindHost
            is ConnectException, is NoRouteToHostException -> TransportFailure.CannotConnect
            is SSLHandshakeException, is SSLPeerUnverifiedException -> TransportFailure.SecureConnectionFailed
            // Android's TLS reports a connection reset mid-read as a plain SSLException:
            // the request may have landed, so it is a lost connection, not a refused one.
            is SSLException, is SocketException -> TransportFailure.ConnectionLost
            else -> TransportFailure.Unknown
        }
        // Offline, a request that never connected is just offline. One that failed after
        // connecting keeps its kind: it may have reached the server, so a write stays unconfirmed.
        val neverConnected = failure == TransportFailure.CannotFindHost || failure == TransportFailure.CannotConnect
        return if (neverConnected && !isOnline()) TransportFailure.NotConnected else failure
    }

    /**
     * Two rejections share 403; the body's `data.code` decides. Anything
     * unrecognised (including a proxy's HTML) stays the read-only-key case.
     */
    private fun forbiddenError(body: ByteArray): ApiError {
        val data = runCatching {
            TimeHexJson.parseToJsonElement(body.decodeToString()).jsonObject["data"]?.jsonObject
        }.getOrNull() ?: return ApiError.ReadOnlyKey
        val code = runCatching { data["code"]?.jsonPrimitive?.contentOrNull }.getOrNull()
        if (code != "account_suspended") return ApiError.ReadOnlyKey
        val until = runCatching { data["suspendedUntil"]?.jsonPrimitive?.doubleOrNull }.getOrNull()
        return ApiError.AccountSuspended(until?.let(Epoch::instantFromMillis))
    }

    private fun <T> decode(body: ByteArray, path: String, deserializer: DeserializationStrategy<T>): T {
        val text = body.decodeToString()
        if (text.isBlank() && deserializer.descriptor.isNullable) {
            @Suppress("UNCHECKED_CAST")
            return null as T
        }
        return try {
            TimeHexJson.decodeFromString(deserializer, text)
        } catch (error: IllegalArgumentException) {
            throw ApiError.Decoding(path, error.message ?: error.toString())
        }
    }
}
