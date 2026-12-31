//
//  TimeHexWatchApp.swift
//  TimeHexWatch
//

import SwiftUI
import WatchConnectivity

@main
struct TimeHexWatchApp: App {
    @State private var session: WatchSession
    private let phone: PhoneLink

    init() {
        // No access group: nothing else on the watch reads the token.
        let session = WatchSession(tokenStore: KeychainDeviceTokenStore(accessGroup: nil))
        let phone = PhoneLink(session: session)
        session.connect(to: phone)
        phone.activate()
        _session = State(initialValue: session)
        self.phone = phone
    }

    var body: some Scene {
        WindowGroup {
            WatchRootView(session: session, phone: phone)
        }
    }
}

/// The watch's end of `WatchLink`.
final class PhoneLink: NSObject, WatchPhone {
    private enum Failure: Error {
        case unreachable
        case unreadable
    }

    private let session: WatchSession

    init(session: WatchSession) {
        self.session = session
    }

    func activate() {
        WCSession.default.delegate = self
        WCSession.default.activate()
    }

    /// Launches the iPhone app in the background when it isn't running.
    func requestCredentials() async throws -> WatchLink.Reply {
        guard WCSession.default.isReachable else { throw Failure.unreachable }
        return try await withCheckedThrowingContinuation { continuation in
            WCSession.default.sendMessage(WatchLink.Request.credentials.message) { message in
                if let reply = WatchLink.Reply(message: message) {
                    continuation.resume(returning: reply)
                } else {
                    continuation.resume(throwing: Failure.unreadable)
                }
            } errorHandler: { error in
                continuation.resume(throwing: error)
            }
        }
    }

    /// Out of reach, the iPhone finds out by itself: it reads the timer again
    /// when it is opened, and every few minutes while a Live Activity shows.
    func flowChanged() {
        guard WCSession.default.isReachable else { return }
        WCSession.default.sendMessage(WatchLink.Request.flowChanged.message, replyHandler: nil)
    }
}

extension PhoneLink: WCSessionDelegate {
    nonisolated func session(_ session: WCSession, activationDidCompleteWith _: WCSessionActivationState, error _: (any Error)?) {
        // What the iPhone said while the watch app was closed.
        let signIn = WatchLink.SignIn(context: session.receivedApplicationContext)
        Task { @MainActor in
            if let signIn {
                await self.session.phoneSignInChanged(signIn)
            }
            await self.session.askPhoneIfNeeded()
        }
    }

    nonisolated func session(_: WCSession, didReceiveApplicationContext context: [String: Any]) {
        guard let signIn = WatchLink.SignIn(context: context) else { return }
        Task { @MainActor in
            await self.session.phoneSignInChanged(signIn)
        }
    }

    nonisolated func sessionReachabilityDidChange(_ session: WCSession) {
        guard session.isReachable else { return }
        Task { @MainActor in
            await self.session.askPhoneIfNeeded()
        }
    }
}
