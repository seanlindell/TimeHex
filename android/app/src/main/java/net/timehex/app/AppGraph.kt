package net.timehex.app

import android.content.Context
import android.text.format.DateFormat
import net.timehex.app.api.ApiClient
import net.timehex.app.api.ApiError
import net.timehex.app.api.HttpTransport
import net.timehex.app.api.ServerSelection
import net.timehex.app.api.SharedPrefs
import net.timehex.app.api.UrlConnectionTransport
import net.timehex.app.auth.DeviceName
import net.timehex.app.auth.KeystoreDeviceTokenStore
import net.timehex.app.auth.SessionStore
import net.timehex.app.net.NetworkMonitor
import net.timehex.app.notify.AndroidTrackingSurfaces
import net.timehex.app.sync.BucketRecents
import net.timehex.app.sync.FlowActions
import net.timehex.app.sync.TrackingSnapshotStore
import net.timehex.app.sync.TrackingSync
import net.timehex.app.time.AccountSettingsStore
import net.timehex.app.time.AccountTimeZoneStore
import net.timehex.app.time.TimezoneAliases
import net.timehex.app.ui.CatalogRevision
import net.timehex.app.work.FlowRefreshScheduler

/**
 * The process-wide objects. Widgets, the notification's actions and the
 * background refresh run in the app's own process on Android, so they share
 * these with the screens rather than rebuilding them.
 */
class AppGraph(val context: Context) {
    val prefs = SharedPrefs.app(context)
    val tokenStore = KeystoreDeviceTokenStore(context)
    val serverSelection = ServerSelection(prefs)
    val network = NetworkMonitor(context)
    val transport: HttpTransport = UrlConnectionTransport()
    val recents = BucketRecents(prefs)
    val snapshots = TrackingSnapshotStore(prefs) { tokenStore.load()?.owner }
    val surfaces = AndroidTrackingSurfaces(context)
    val sync = TrackingSync(snapshots, recents, surfaces)
    val actions = FlowActions(sync, recents, ::backgroundClient)
    val refreshScheduler = FlowRefreshScheduler(context)
    val catalogRevision = CatalogRevision()
    val settings = AccountSettingsStore(prefs)

    init {
        ApiError.is24HourClock = { settings.clockFormat.is24Hour(DateFormat.is24HourFormat(context)) }
    }

    val timeZones by lazy {
        val json = context.assets.open("timezone_aliases.json").bufferedReader().use { it.readText() }
        AccountTimeZoneStore(prefs, TimezoneAliases(json))
    }

    /** Main-thread state; built on first use by the activity. */
    val session by lazy {
        SessionStore(
            tokenStore = tokenStore,
            serverSelection = serverSelection,
            deviceName = { DeviceName.current(context) },
            clientFactory = SessionStore.ClientFactory.with(transport, network::currentlyOnline),
            onSignedOut = ::signedOut,
        )
    }

    /**
     * A client for work outside the screens, or null when nobody is signed in.
     * It has no unauthorized handler: a 401 here clears what the surfaces show
     * (`TrackingSync.credentialRejected`), and the app signs out on its own
     * next request.
     */
    fun backgroundClient(): ApiClient? {
        val environment = serverSelection.environment
        if (tokenStore.token(environment.credentialScope) == null) return null
        return ApiClient(
            environment,
            transport,
            isOnline = network::currentlyOnline,
            tokenProvider = { tokenStore.token(environment.credentialScope)?.key },
        )
    }

    val isSignedIn: Boolean get() = tokenStore.token(serverSelection.environment.credentialScope) != null

    private suspend fun signedOut() {
        timeZones.clear()
        settings.clear()
        refreshScheduler.cancel()
        sync.signOut()
    }
}
