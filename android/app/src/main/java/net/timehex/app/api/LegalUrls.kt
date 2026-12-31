package net.timehex.app.api

/**
 * Hosted legal pages opened from the app (#401).
 *
 * Always points at `timehex.net` — even when the app talks to a self-hosted
 * server or a debug build's local server — because that policy is the one that
 * covers the app. The `?app=1` query opens the header-free view so nothing
 * reachable from inside the app leads to pricing or checkout.
 */
object LegalUrls {
    const val PRIVACY_POLICY = "https://timehex.net/privacy?app=1"
    const val TERMS_OF_SERVICE = "https://timehex.net/terms?app=1"
}
