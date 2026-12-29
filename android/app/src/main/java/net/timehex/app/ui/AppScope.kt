package net.timehex.app.ui

import androidx.compose.runtime.staticCompositionLocalOf
import kotlinx.coroutines.CoroutineScope

/**
 * The activity's long-lived scope, for session-level work (sign-in, sign-out,
 * a server switch) that changes which screens exist and so must not be
 * cancelled when the screen that started it leaves.
 */
val LocalAppScope = staticCompositionLocalOf<CoroutineScope> { error("LocalAppScope is not provided") }
