package net.timehex.app.net

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.Handler
import android.os.Looper
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import java.util.concurrent.atomic.AtomicBoolean

/** What a screen needs to know about connectivity; an interface so stores test without the system. */
interface ConnectivityReporting {
    val isOnline: Boolean
}

/**
 * Reachability for the whole app. "Is there a usable route right now" is not
 * "the next request will succeed" (the server can be down, a captive portal
 * looks online), so this drives the offline banner and resync-on-reconnect,
 * while a request that fails anyway still reports its own error.
 */
class NetworkMonitor(context: Context) : ConnectivityReporting {
    private val connectivity = context.applicationContext.getSystemService(ConnectivityManager::class.java)
    private val main = Handler(Looper.getMainLooper())

    /** Starts optimistic: flashing an offline banner before the first callback would be wrong far more often than right. */
    override var isOnline by mutableStateOf(true)
        private set

    /** Bumped on every offline-to-online transition, so screens can resync on it. */
    var reconnectCount by mutableIntStateOf(0)
        private set

    /** Readable from any thread, for the HTTP layer's offline classification. */
    private val onlineFlag = AtomicBoolean(true)
    private var started = false

    fun currentlyOnline(): Boolean = onlineFlag.get()

    fun start() {
        if (started) return
        started = true
        apply(hasInternet(connectivity.activeNetwork))
        connectivity.registerDefaultNetworkCallback(
            object : ConnectivityManager.NetworkCallback() {
                override fun onCapabilitiesChanged(network: Network, capabilities: NetworkCapabilities) {
                    post(capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET))
                }

                override fun onLost(network: Network) = post(false)
            },
        )
    }

    private fun hasInternet(network: Network?): Boolean = network != null &&
        connectivity.getNetworkCapabilities(network)?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) == true

    private fun post(online: Boolean) {
        onlineFlag.set(online)
        main.post { apply(online) }
    }

    /** Separate from the callback so the transition logic is testable. */
    fun apply(online: Boolean) {
        onlineFlag.set(online)
        if (online == isOnline) return
        isOnline = online
        if (online) reconnectCount += 1
    }
}
