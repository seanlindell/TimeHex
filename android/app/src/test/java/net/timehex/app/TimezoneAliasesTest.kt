package net.timehex.app

import net.timehex.app.time.TimezoneAliases
import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.File

class TimezoneAliasesTest {
    /** Unit tests run in the module directory (`android/app`). */
    private val bundled = File("src/main/assets/timezone_aliases.json")

    @Test
    fun theBundledCopyMatchesTheServersTable() {
        val shared = File("../../shared/utils/timezoneAliases.json")
        assertEquals(
            "android/app/src/main/assets/timezone_aliases.json must be a byte-for-byte copy of shared/utils/timezoneAliases.json",
            shared.readText(),
            bundled.readText(),
        )
    }

    @Test
    fun legacyNamesResolveToTheirCanonicalZone() {
        val aliases = TimezoneAliases(bundled.readText())
        assertEquals("asia/kolkata", aliases.canonical("Asia/Calcutta"))
        assertEquals("america/chicago", aliases.canonical("America/Chicago"))
    }
}
