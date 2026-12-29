package net.timehex.app

import kotlinx.coroutines.test.runTest
import net.timehex.app.api.ApiClient
import net.timehex.app.api.ApiEnvironment
import net.timehex.app.api.ApiError
import net.timehex.app.api.HttpRequest
import net.timehex.app.api.HttpTransport
import net.timehex.app.api.RetryPolicy
import net.timehex.app.api.TimeHexJson
import net.timehex.app.api.TransportFailure
import net.timehex.app.api.UrlConnectionTransport
import net.timehex.app.api.buckets
import net.timehex.app.api.currentFlow
import net.timehex.app.api.dayRecords
import net.timehex.app.api.deleteEntry
import net.timehex.app.api.goalProgress
import net.timehex.app.api.goals
import net.timehex.app.api.signupAvailability
import net.timehex.app.api.tags
import net.timehex.app.model.DayComposite
import net.timehex.app.tracking.ActionOutcome
import net.timehex.app.model.Entry
import net.timehex.app.model.GoalStatusValue
import net.timehex.app.model.HourlyHeatmap
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.net.InetAddress
import java.net.SocketException
import java.net.UnknownHostException
import java.net.ServerSocket
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

class ModelDecodingTest {
    @Test
    fun anIdleFlowIsAllNulls() = runTest {
        val transport = FakeTransport()
        transport.respond("flow/current", """{"Id":null,"StartTime":null,"IsRunning":false,"Tags":[]}""")
        val flow = client(transport).currentFlow()
        assertFalse(flow.isRunning)
        assertNull(flow.startInstant)
    }

    @Test
    fun aRunningFlowCarriesFractionalSeconds() = runTest {
        val transport = FakeTransport()
        transport.respond(
            "flow/current",
            """{"Id":4,"StartTime":1780000000.75,"TimeBucketId":2,"TimeBucketName":"Deep work","IsRunning":true,"Tags":[3],"Extra":"ignored"}""",
        )
        val flow = client(transport).currentFlow()
        assertTrue(flow.isRunning)
        assertEquals(1_780_000_000L, flow.startSeconds)
        assertEquals(listOf(3), flow.tags)
    }

    @Test
    fun entriesFallBackToStoredTimesWithoutOwnership() {
        val entry = TimeHexJson.decodeFromString(
            Entry.serializer(),
            """{"Id":1,"StartTime":100,"EndTime":400,"OwnedStartTime":200,"Tags":[{"Id":5,"Name":"Call","Code":"CALL"}]}""",
        )
        assertEquals(300.0, entry.duration, 0.0)
        assertEquals(200.0, entry.ownedDuration, 0.0)
        val legacy = TimeHexJson.decodeFromString(Entry.serializer(), """{"Id":1,"StartTime":100,"EndTime":400}""")
        assertEquals(300.0, legacy.ownedDuration, 0.0)
    }

    @Test
    fun goalStatusesAndWeightsAreLenient() = runTest {
        val transport = FakeTransport()
        transport.respond(
            "goal/progress",
            """[{"GoalId":1,"Name":"Focus","Code":"FOCU","Status":"complete","Min":3600,"Duration":5400},
                {"GoalId":2,"Name":"Email","Code":"MAIL","Status":"something-new","Max":1800}]""",
        )
        transport.respond("goal/all", """[{"Id":1,"Name":"Focus","Code":"FOCU","Weight":"1.50"}]""")
        val api = client(transport)
        val progress = api.goalProgress()
        assertEquals(GoalStatusValue.Complete, progress[0].status)
        assertEquals(1.0, progress[0].fractionOfMinimum!!, 0.0)
        assertEquals(GoalStatusValue.Incomplete, progress[1].status)
        assertNull(progress[1].fractionOfMinimum)
        assertEquals(1.5, api.goals().single().weight, 0.0)
    }

    @Test
    fun dayCompositeTotalsByBucketLargestFirst() {
        val composite = TimeHexJson.decodeFromString(
            DayComposite.serializer(),
            """{"entries":[
                {"id":1,"start_time":0,"end_time":600,"time_bucket_id":1,"time_bucket_code":"AAA","time_bucket_name":"A"},
                {"id":2,"start_time":600,"end_time":2400,"time_bucket_id":2,"time_bucket_code":"BBB","time_bucket_name":"B"},
                {"id":3,"start_time":2400,"end_time":3000,"time_bucket_id":1,"time_bucket_code":"AAA","time_bucket_name":"A"},
                {"id":4,"start_time":3000,"end_time":3100,"owned_start_time":3050}
              ],"goalStatuses":[],"dayPercentage":42.5}""",
        )
        assertEquals(listOf("B", "A", "No bucket"), composite.bucketTotals.map { it.name })
        assertEquals(1200.0, composite.bucketTotals[1].duration, 0.0)
        assertEquals(3050.0, composite.trackedTotal, 0.0)
    }

    @Test
    fun recordsArriveOnePerDayWithoutDates() = runTest {
        val transport = FakeTransport()
        transport.respond("record/days", """[{"totalPercentage":50},{"totalPercentage":null},{}]""")
        val records = client(transport).dayRecords("2026-07-01", "2026-07-03")
        assertEquals(3, records.size)
        assertTrue(records[0].hasData)
        assertFalse(records[1].hasData)
        assertEquals("startDate=2026-07-01&endDate=2026-07-03", transport.requests.single().url.substringAfter("?"))
    }

    @Test
    fun heatmapsLookUpBucketsByHour() {
        val heatmap = TimeHexJson.decodeFromString(
            HourlyHeatmap.serializer(),
            """{"Buckets":[{"Id":7,"Name":"Deep work","Color":"#22c55e"}],"Combined":[null,7],"Weekly":[[7]]}""",
        )
        assertTrue(heatmap.hasData)
        assertEquals("Deep work", heatmap.bucket(1)?.name)
        assertNull(heatmap.bucket(0))
        assertEquals(7, heatmap.bucket(0, dayIndex = 0)?.id)
        assertNull(heatmap.bucket(5, dayIndex = 6))
    }
}

class ApiClientTest {
    @Test
    fun theTokenIsSentRawAndOnlyWhereAsked() = runTest {
        val transport = FakeTransport()
        transport.respond("bucket/all", "[]")
        transport.respond("auth/signup", """{"Enabled":true}""")
        val api = client(transport, token = "secret-token")
        api.buckets()
        api.signupAvailability()
        assertEquals("secret-token", transport.requests("bucket/all").single().headers["Authorization"])
        assertNull(transport.requests("auth/signup").single().headers["Authorization"])
        assertEquals("https://timehex.example.com/api/bucket/all", transport.requests("bucket/all").single().url)
    }

    @Test
    fun aRejectedTokenIsReportedWithTheTokenItCarried() = runTest {
        val transport = FakeTransport()
        transport.respond("bucket/all", "{}", status = 401)
        var rejected: String? = null
        val api = ApiClient(ApiEnvironment.Custom("https://timehex.example.com"), transport, RetryPolicy.None, tokenProvider = { "old" }, onUnauthorized = { rejected = it })
        try {
            api.buckets()
            fail("expected a 401")
        } catch (error: ApiError) {
            assertEquals(ApiError.Unauthorized, error)
        }
        assertEquals("old", rejected)
    }

    @Test
    fun getsRetryTransientFailuresButPostsNever() = runTest {
        val transport = FakeTransport()
        transport.respond("bucket/all", "busy", status = 503)
        transport.respond("bucket/all", "[]")
        transport.respond("entry/delete", "busy", status = 503)
        val api = ApiClient(ApiEnvironment.Custom("https://timehex.example.com"), transport, RetryPolicy(2, 0))
        assertEquals(0, api.buckets().size)
        assertEquals(2, transport.requests("bucket/all").size)
        try {
            api.deleteEntry(1)
            fail("expected a 503")
        } catch (error: ApiError) {
            assertEquals(503, (error as ApiError.Http).status)
        }
        assertEquals(1, transport.requests("entry/delete").size)
    }

    @Test
    fun aSuspendedAccountIsItsOwnError() = runTest {
        val transport = FakeTransport()
        transport.respond("bucket/all", """{"data":{"code":"account_suspended"}}""", status = 403)
        transport.respond("tag/all", "<html>forbidden</html>", status = 403)
        val api = client(transport)
        try {
            api.buckets()
            fail("expected a 403")
        } catch (error: ApiError) {
            assertTrue(error.toString(), error is ApiError.AccountSuspended)
        }
        try {
            api.tags()
            fail("expected a 403")
        } catch (error: ApiError) {
            assertEquals(ApiError.ReadOnlyKey, error)
        }
    }

    @Test
    fun anUnreachableServerOfflineIsReportedAsOffline() = runTest {
        val unreachable = HttpTransport { _: HttpRequest -> throw UnknownHostException("timehex.example.com") }
        val api = ApiClient(ApiEnvironment.Custom("https://timehex.example.com"), unreachable, RetryPolicy.None, isOnline = { false })
        try {
            api.buckets()
            fail("expected a transport error")
        } catch (error: ApiError) {
            assertEquals(ApiError.Transport(TransportFailure.NotConnected), error)
            assertTrue(error.isOffline)
        }
    }

    @Test
    fun aTlsResetMidReadIsALostConnectionButAFailedHandshakeIsNot() = runTest {
        suspend fun failureFor(error: java.io.IOException): ApiError {
            val api = ApiClient(ApiEnvironment.Custom("https://timehex.example.com"), HttpTransport { _: HttpRequest -> throw error }, RetryPolicy.None)
            return try {
                api.buckets()
                fail("expected a transport error")
                throw AssertionError()
            } catch (failure: ApiError) {
                failure
            }
        }
        // How Conscrypt reports a reset while reading the response: the save may have landed.
        val reset = failureFor(javax.net.ssl.SSLException("Read error: ssl=0x7: I/O error during system call, Connection reset by peer"))
        assertEquals(ApiError.Transport(TransportFailure.ConnectionLost), reset)
        assertTrue(ActionOutcome.failure(reset, "Couldn't add the entry.").isUnconfirmed)
        val handshake = failureFor(javax.net.ssl.SSLHandshakeException("Trust anchor for certification path not found."))
        assertEquals(ApiError.Transport(TransportFailure.SecureConnectionFailed), handshake)
        assertFalse(ActionOutcome.failure(handshake, "Couldn't add the entry.").isUnconfirmed)
    }

    @Test
    fun aConnectionLostMidRequestStaysUnconfirmedEvenOnceOffline() = runTest {
        // The server may have saved the entry before the network went away.
        val dropped = HttpTransport { _: HttpRequest -> throw SocketException("Connection reset") }
        val api = ApiClient(ApiEnvironment.Custom("https://timehex.example.com"), dropped, RetryPolicy.None, isOnline = { false })
        try {
            api.buckets()
            fail("expected a transport error")
        } catch (error: ApiError) {
            assertEquals(ApiError.Transport(TransportFailure.ConnectionLost), error)
            assertTrue(ActionOutcome.failure(error, "Couldn't add the entry.").isUnconfirmed)
        }
    }
}

class UrlConnectionTransportTest {
    @Test
    fun anEmptyPostStillSendsItsLengthAsJson() = runTest {
        ServerSocket(0, 1, InetAddress.getLoopbackAddress()).use { server ->
            val headers = CompletableFuture<List<String>>()
            thread {
                server.accept().use { socket ->
                    val reader = socket.getInputStream().bufferedReader()
                    headers.complete(generateSequence { reader.readLine() }.takeWhile { it.isNotEmpty() }.toList())
                    socket.getOutputStream().write("HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}".toByteArray())
                }
            }
            val response = UrlConnectionTransport().execute(
                HttpRequest("http://127.0.0.1:${server.localPort}/api/flow/stop", "POST", emptyMap()),
            )
            assertEquals(200, response.status)
            val sent = headers.get(5, TimeUnit.SECONDS)
            assertTrue(sent.any { it.equals("Content-Length: 0", ignoreCase = true) })
            // Left unlabelled, HttpURLConnection calls it a form post, which the server refuses with a 415.
            assertEquals(
                listOf("application/json"),
                sent.filter { it.startsWith("Content-Type:", ignoreCase = true) }.map { it.substringAfter(':').trim() },
            )
        }
    }
}

internal fun client(transport: FakeTransport, token: String? = "token") =
    ApiClient(ApiEnvironment.Custom("https://timehex.example.com"), transport, RetryPolicy.None, tokenProvider = { token })
