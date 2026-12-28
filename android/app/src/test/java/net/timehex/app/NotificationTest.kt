package net.timehex.app

import net.timehex.app.api.TimeHexJson
import net.timehex.app.model.CurrentFlow
import net.timehex.app.notify.FlowNotificationState
import net.timehex.app.sync.TrackingSnapshot
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class FlowNotificationStateTest {
    private val state = FlowNotificationState(FakeSharedPreferences())

    private fun flow(id: Int, startedAt: Long) = TrackingSnapshot.Flow.of(
        TimeHexJson.decodeFromString<CurrentFlow>(
            """{"Id":$id,"StartTime":$startedAt,"IsRunning":true,"TimeBucketName":"Reading","Tags":[]}""",
        ),
    )!!

    @Test
    fun aSwipedNotificationStaysAwayFromBackgroundReadsUntilTheAppOpens() {
        val reading = flow(7, 1798300000)
        assertTrue(state.shows(reading))

        state.swiped(reading.startedAtMillis)
        // The poll, a widget and the notification's own Refresh all read the same flow.
        assertFalse(state.shows(reading))
        assertFalse(state.shows(reading))

        state.appOpened()
        assertTrue(state.shows(reading))
    }

    @Test
    fun stoppingForgetsTheSwipeAndTheNextFlowShows() {
        val reading = flow(7, 1798300000)
        state.swiped(reading.startedAtMillis)

        // A different flow started elsewhere shows even before anything stops.
        assertTrue(state.shows(flow(8, 1798303600)))

        // Stopping forgets the swipe, so a flow that starts at the same minute later still shows.
        state.stopped()
        assertTrue(state.shows(reading))
    }
}
