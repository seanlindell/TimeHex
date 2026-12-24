package net.timehex.app.api

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URI
import java.net.URL

class HttpRequest(
    val url: String,
    val method: String,
    val headers: Map<String, String>,
    val body: ByteArray? = null,
)

class HttpResponse(val status: Int, val body: ByteArray)

/** The one seam between `ApiClient` and the network, so tests can stand in for it. */
fun interface HttpTransport {
    /** @throws IOException when the server can't be reached. */
    suspend fun execute(request: HttpRequest): HttpResponse
}

/**
 * `HttpURLConnection`, with redirects handled here rather than by the platform.
 *
 * A TimeHex server never redirects an API call, and a redirect that leaves the
 * origin (a captive portal, a proxy, an https → http downgrade) would carry the
 * `Authorization` header — the device token or a password — to someone else.
 * So only a same-origin redirect of a GET is followed; anything else comes
 * back as its 3xx, which the client reports as an HTTP error.
 */
class UrlConnectionTransport(
    private val connectTimeoutMs: Int = 15_000,
    private val readTimeoutMs: Int = 30_000,
) : HttpTransport {
    override suspend fun execute(request: HttpRequest): HttpResponse = withContext(Dispatchers.IO) {
        var url = request.url
        repeat(MAX_REDIRECTS + 1) {
            ensureActive()
            val connection = (URL(url).openConnection() as HttpURLConnection).apply {
                instanceFollowRedirects = false
                connectTimeout = connectTimeoutMs
                readTimeout = readTimeoutMs
                requestMethod = request.method
                useCaches = false
                request.headers.forEach { (name, value) -> setRequestProperty(name, value) }
            }
            try {
                // A POST with nothing to send still says so: without a Content-Length a strict proxy answers 411.
                // Unlabelled, HttpURLConnection sends that empty body as a form post, which the server refuses (415).
                val body = request.body ?: ByteArray(0).takeIf { request.method == "POST" }?.also {
                    if (request.headers.keys.none { it.equals("Content-Type", ignoreCase = true) }) {
                        connection.setRequestProperty("Content-Type", "application/json")
                    }
                }
                body?.let { body ->
                    connection.doOutput = true
                    connection.setFixedLengthStreamingMode(body.size)
                    connection.outputStream.use { it.write(body) }
                }
                val status = connection.responseCode
                val location = connection.getHeaderField("Location")
                if (status in 300..399 && location != null && request.method == "GET") {
                    val next = URI(url).resolve(location).toString()
                    if (RedirectGuard.isSameOrigin(url, next)) {
                        url = next
                        return@repeat
                    }
                }
                val stream = if (status >= 400) connection.errorStream else connection.inputStream
                val bytes = stream?.use { it.readBytes() } ?: ByteArray(0)
                return@withContext HttpResponse(status, bytes)
            } finally {
                connection.disconnect()
            }
        }
        throw IOException("Too many redirects")
    }

    private companion object {
        const val MAX_REDIRECTS = 5
    }
}

object RedirectGuard {
    /** Scheme, host and port all match, with default ports filled in. */
    fun isSameOrigin(lhs: String, rhs: String): Boolean {
        val left = runCatching { URI(lhs) }.getOrNull() ?: return false
        val right = runCatching { URI(rhs) }.getOrNull() ?: return false
        val leftScheme = left.scheme?.lowercase() ?: return false
        val rightScheme = right.scheme?.lowercase() ?: return false
        val leftHost = left.host?.lowercase() ?: return false
        val rightHost = right.host?.lowercase() ?: return false
        return leftScheme == rightScheme && leftHost == rightHost &&
            port(left, leftScheme) == port(right, rightScheme)
    }

    private fun port(uri: URI, scheme: String): Int? = if (uri.port != -1) {
        uri.port
    } else {
        when (scheme) {
            "https" -> 443
            "http" -> 80
            else -> null
        }
    }
}
