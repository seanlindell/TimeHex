//
//  NetworkMonitor.swift
//  TimeHex
//

import Foundation
import Network
import Observation

/// What a screen needs to know about connectivity.
///
/// A protocol rather than a concrete type so stores can be tested without
/// `NWPathMonitor`, whose path updates can't be driven from a test.
@MainActor
protocol ConnectivityReporting: AnyObject {
    var isOnline: Bool { get }
}

/// Reachability for the whole app, backed by `NWPathMonitor`.
///
/// This answers "is there a usable route right now", which is *not* the same as
/// "the next request will succeed" — the server can still be down, and a
/// captive portal looks online. So it drives the pre-emptive "you're offline"
/// state and the resync-on-reconnect trigger, while a request that fails anyway
/// still reports its own error (`APIError.isOffline`).
@MainActor
@Observable
final class NetworkMonitor: ConnectivityReporting {
    /// Starts optimistic: the first path arrives asynchronously, and flashing an
    /// offline banner during that gap would be wrong far more often than right.
    private(set) var isOnline = true

    /// Bumped on every offline → online transition so views can `.onChange` it
    /// and resync. A `Bool` alone can't do that job: two disconnections in a row
    /// both land on `true` and the second wouldn't fire.
    private(set) var reconnectCount = 0

    @ObservationIgnored private let monitor = NWPathMonitor()
    @ObservationIgnored private var isStarted = false

    /// Idempotent — `NWPathMonitor` traps on a second `start(queue:)`.
    func start() {
        guard !isStarted else { return }
        isStarted = true

        monitor.pathUpdateHandler = { [weak self] path in
            let online = path.status == .satisfied
            // The handler runs on the monitor's queue, so the hop is required;
            // `weak` is repeated on the Task because the capture crosses an
            // isolation boundary.
            Task { @MainActor [weak self] in
                self?.apply(isOnline: online)
            }
        }
        monitor.start(queue: DispatchQueue(label: "net.timehex.network-monitor"))
    }

    /// Separate from the handler so tests can exercise the transition logic.
    func apply(isOnline online: Bool) {
        guard online != isOnline else { return }
        isOnline = online
        if online {
            reconnectCount += 1
        }
    }
}
