package net.timehex.app

import net.timehex.app.api.ApiEnvironment
import net.timehex.app.api.ServerAddress
import net.timehex.app.auth.EmailVerificationLink
import net.timehex.app.auth.SignupValidation
import net.timehex.app.ui.components.CodeRules
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class ValidationTest {
    @Test
    fun serverAddressesNormalize() {
        assertEquals("https://timehex.example.com", ServerAddress.normalize("  timehex.example.com/ "))
        assertEquals("https://timehex.example.com:8443/app", ServerAddress.normalize("HTTPS://TimeHex.Example.com:8443/app/"))
        assertEquals("http://192.168.1.20:3000", ServerAddress.normalize("http://192.168.1.20:3000"))
        assertEquals("http://localhost:3000", ServerAddress.normalize("http://localhost:3000"))
        assertEquals("http://nas.local", ServerAddress.normalize("http://nas.local"))
        assertEquals("http://10.0.2.2:3100", ServerAddress.normalize("http://10.0.2.2:3100"))
    }

    @Test
    fun serverAddressesRefuseWhatTheAppCannotUse() {
        assertThrows(ServerAddress.Invalid.Empty::class.java) { ServerAddress.normalize("  ") }
        assertThrows(ServerAddress.Invalid.InsecureRemoteHost::class.java) { ServerAddress.normalize("http://timehex.example.com") }
        assertThrows(ServerAddress.Invalid.InsecureRemoteHost::class.java) { ServerAddress.normalize("http://8.8.8.8") }
        assertThrows(ServerAddress.Invalid.UnsupportedScheme::class.java) { ServerAddress.normalize("ftp://timehex.example.com") }
    }

    @Test
    fun privateRangesAreLocal() {
        assertTrue(ServerAddress.isLocalNetworkHost("172.16.0.1"))
        assertTrue(ServerAddress.isLocalNetworkHost("127.0.0.1"))
        assertFalse(ServerAddress.isLocalNetworkHost("172.32.0.1"))
        assertFalse(ServerAddress.isLocalNetworkHost("example.com"))
    }

    @Test
    fun displayNamesShowTheSchemeOnlyForHttp() {
        assertEquals("timehex.example.com", ServerAddress.displayName("https://timehex.example.com"))
        assertEquals("http://192.168.1.20:3000", ServerAddress.displayName("http://192.168.1.20:3000"))
    }

    @Test
    fun verificationTokensComeOutOfLinksOrStandAlone() {
        assertEquals("abc123", EmailVerificationLink.token("https://timehex.net/verifyemail?token=abc123"))
        assertEquals("a b", EmailVerificationLink.token("https://timehex.net/verifyemail?x=1&token=a%20b"))
        assertEquals("abc123", EmailVerificationLink.token("  abc123 "))
        assertNull(EmailVerificationLink.token("https://timehex.net/verifyemail"))
        assertNull(EmailVerificationLink.token(""))
    }

    @Test
    fun verificationLinksMustComeFromTheCurrentServer() {
        val server = ApiEnvironment.Custom("https://timehex.example.com")
        assertTrue(EmailVerificationLink.isFrom(server, "https://timehex.example.com/verifyemail?token=a"))
        assertFalse(EmailVerificationLink.isFrom(server, "https://evil.example.com/verifyemail?token=a"))
        assertFalse(EmailVerificationLink.isFrom(server, "http://timehex.example.com/verifyemail?token=a"))
    }

    @Test
    fun signupValidationMirrorsTheServer() {
        assertEquals("Enter your name.", SignupValidation.error("", "a@b.co", "password1", "password1"))
        assertEquals("Enter a valid email address.", SignupValidation.error("A", "a@b", "password1", "password1"))
        assertEquals("Use at least 8 characters for your password.", SignupValidation.error("A", "a@b.co", "short", "short"))
        val long = "x".repeat(1025)
        assertEquals("Use at most 1,024 characters for your password.", SignupValidation.error("A", "a@b.co", long, long))
        assertEquals("Passwords don't match.", SignupValidation.error("A", "a@b.co", "password1", "password2"))
        assertNull(SignupValidation.error("A", "a@b.co", "password1", "password1"))
        // Code points, as the server counts: four emoji are four characters, not eight.
        val emoji = "😀".repeat(4)
        assertEquals("Use at least 8 characters for your password.", SignupValidation.error("A", "a@b.co", emoji, emoji))
        val longEmoji = "😀".repeat(1024)
        assertNull(SignupValidation.error("A", "a@b.co", longEmoji, longEmoji))
    }

    @Test
    fun codesAreThreeOrFourCapitalsOrDigits() {
        assertTrue(CodeRules.isValid("DW1"))
        assertTrue(CodeRules.isValid("WORK"))
        assertFalse(CodeRules.isValid("dw1"))
        assertFalse(CodeRules.isValid("WO"))
        assertFalse(CodeRules.isValid("WORKS"))
        // A legacy code stays editable while it's unchanged.
        assertTrue(CodeRules.isValid("legacy-code", original = "legacy-code"))
        assertFalse(CodeRules.isValid("legacy-code", original = "other"))
    }

    @Test
    fun namesAreAtMost255Characters() {
        assertTrue(CodeRules.isValidName("Deep work"))
        assertFalse(CodeRules.isValidName("   "))
        assertTrue(CodeRules.isValidName("x".repeat(255)))
        assertFalse(CodeRules.isValidName("x".repeat(256)))
        // Counted in code points, as the server counts them.
        assertTrue(CodeRules.isValidName("😀".repeat(255)))
    }
}
