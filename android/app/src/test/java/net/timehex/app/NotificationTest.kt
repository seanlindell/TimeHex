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

    private fun swipe(flow: TrackingSnapshot.Flow) = state.swiped(FlowNotificationState.keyOf(flow))

    @Test
    fun aSwipedNotificationStaysAwayFromBackgroundReadsUntilTheAppOpens() {
        val reading = flow(7, 1798300000)
        assertTrue(state.shows(reading))

        swipe(reading)
        // The poll, a widget and the notification's own Refresh all read the same flow.
        assertFalse(state.shows(reading))
        // Its start corrected on the web: flow/replace keeps the id, so it is the same timer.
        assertFalse(state.shows(flow(7, 1798299400)))

        state.appOpened()
        assertTrue(state.shows(reading))
    }

    @Test
    fun stoppingForgetsTheSwipeAndTheNextFlowShows() {
        val reading = flow(7, 1798300000)
        swipe(reading)

        // A switch or a split elsewhere makes a new flow id, which shows even before anything stops.
        assertTrue(state.shows(flow(8, 1798303600)))

        // Stopping forgets the swipe.
        state.stopped()
        assertTrue(state.shows(reading))
    }
}
