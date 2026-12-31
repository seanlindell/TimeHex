//
//  PhoneWatchLink.swift
//  TimeHex
//

import UIKit
import WatchConnectivity

/// The iPhone's end of `WatchLink`: hands the watch app this app's sign-in,
/// and catches up when the watch changes the timer.
///
/// The watch's messages launch the app in the background, where there is no
/// `SessionStore`, so everything here reads the shared containers, as the
/// widgets do.
final nonisolated class PhoneWatchLink: NSObject, Sendable {
    static let shared = PhoneWatchLink()

    /// Posted when the watch changed the timer, for a Track tab that is on
    /// screen at the time.
    static let flowChanged = Notification.Name("timehex.watchChangedFlow")

    /// Has to run before the app finishes launching: a message that launched
    /// it is delivered as soon as the session is active. Does nothing on an
    /// iPad, which has no watch.
    func activate() {
        guard WCSession.isSupported() else { return }
        WCSession.default.delegate = self
        WCSession.default.activate()
    }

    /// Tells the watch who is signed in, so that it asks for the new token or
    /// forgets the old one.
    ///
    /// Only to be called with the app in front. In the background the Keychain
    /// may still be locked, which looks the same as being signed out.
    func announceSignIn() {
        guard WCSession.isSupported() else { return }
        let session = WCSession.default
        guard session.activationState == .activated else { return }

        let owner = Self.credentials?.token.owner
        if let last = WatchLink.SignIn(context: session.applicationContext), last.owner == owner {
            return
        }
        // Fails when there is no watch, or no TimeHex on it. A watch app that
        // is installed later asks by itself when it is opened.
        try? session.updateApplicationContext(WatchLink.SignIn(owner: owner, sentAt: Date()).context)
    }

    @MainActor
    private func announceSignInIfActive() {
        if UIApplication.shared.applicationState == .active {
            announceSignIn()
        }
    }

    private static var credentials: WatchLink.Credentials? {
        WatchLink.Credentials(tokenStore: KeychainDeviceTokenStore(), environment: .default)
    }

    /// The Live Activity and the widgets would otherwise keep counting a timer
    /// the watch has stopped until their next poll.
    @MainActor
    private func catchUp() async {
        let task = UIApplication.shared.beginBackgroundTask()
        defer { UIApplication.shared.endBackgroundTask(task) }

        NotificationCenter.default.post(name: Self.flowChanged, object: nil)
        if let client = SharedAPIClient.make() {
            await TrackingSync.refresh(client: client)
        }
    }
}

nonisolated extension PhoneWatchLink: WCSessionDelegate {
    func session(_: WCSession, activationDidCompleteWith _: WCSessionActivationState, error _: (any Error)?) {
        Task { await announceSignInIfActive() }
    }

    /// A watch was paired, or got the app.
    func sessionWatchStateDidChange(_: WCSession) {
        Task { await announceSignInIfActive() }
    }

    /// The watch app was opened, or came back into range: another go for an
    /// announcement that failed. One that arrived isn't sent again.
    func sessionReachabilityDidChange(_ session: WCSession) {
        guard session.isReachable else { return }
        Task { await announceSignInIfActive() }
    }

    func session(_: WCSession, didReceiveMessage message: [String: Any], replyHandler: @escaping ([String: Any]) -> Void) {
        guard WatchLink.Request(message: message) == .credentials else {
            replyHandler([:])
            return
        }
        replyHandler(WatchLink.Reply(credentials: Self.credentials, sentAt: Date()).message)
    }

    func session(_: WCSession, didReceiveMessage message: [String: Any]) {
        guard WatchLink.Request(message: message) == .flowChanged else { return }
        Task { await catchUp() }
    }

    func sessionDidBecomeInactive(_: WCSession) {}

    /// The user switched to another watch: start over with that one.
    func sessionDidDeactivate(_ session: WCSession) {
        session.activate()
    }
}
