package net.timehex.app.ui

import android.text.format.DateFormat
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.compose.LifecycleResumeEffect
import net.timehex.app.model.ClockFormat

/**
 * Whether times of day are shown and picked on a 24-hour clock. Every screen
 * reads this one value, so the text beside a picker can't disagree with it.
 */
val LocalIs24HourClock = compositionLocalOf<Boolean> { error("No clock provided") }

/** Provides the clock `format` asks for, which under Automatic is the device's. */
@Composable
fun ProvideClock(format: ClockFormat, content: @Composable () -> Unit) {
    val context = LocalContext.current
    var deviceIs24Hour by remember { mutableStateOf(DateFormat.is24HourFormat(context)) }
    // The device's switch restarts nothing, so look again on the way back from its settings.
    LifecycleResumeEffect(context) {
        deviceIs24Hour = DateFormat.is24HourFormat(context)
        onPauseOrDispose { }
    }
    CompositionLocalProvider(LocalIs24HourClock provides format.is24Hour(deviceIs24Hour), content = content)
}
