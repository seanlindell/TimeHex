package net.timehex.app

import net.timehex.app.api.ApiEnvironment
import net.timehex.app.api.LegalUrls
import net.timehex.app.api.ServerSelection
import org.junit.Assert.assertEquals
import org.junit.Test

class LegalUrlsTest {
    @Test
    fun legalUrlsAlwaysPointAtHostedAppView() {
        assertEquals("https://timehex.net/privacy?app=1", LegalUrls.PRIVACY_POLICY)
        assertEquals("https://timehex.net/terms?app=1", LegalUrls.TERMS_OF_SERVICE)

        // Selecting a self-hosted server never changes where the legal links open.
        val selection = ServerSelection(FakeSharedPreferences()).apply {
            select("https://selfhosted.example.com")
        }
        assertEquals(ApiEnvironment.Custom("https://selfhosted.example.com"), selection.environment)
        assertEquals("https://timehex.net/privacy?app=1", LegalUrls.PRIVACY_POLICY)
        assertEquals("https://timehex.net/terms?app=1", LegalUrls.TERMS_OF_SERVICE)
    }
}
