//
//  RootView.swift
//  TimeHex
//

import SwiftUI

/// Chooses between the sign-in screen and the app shell.
///
/// `.restoring` renders a blank branded screen rather than the sign-in form:
/// reading the Keychain is fast, but showing sign-in first would flash it at
/// users who are already signed in.
struct RootView: View {
    @Environment(\.scenePhase) private var scenePhase
    @State private var session: SessionStore = {
        #if DEBUG
            // Exercise signed-out UI without reading or deleting a simulator's saved token.
            if ProcessInfo.processInfo.arguments.contains("-UITestSignedOut") {
                return SessionStore(tokenStore: InMemoryDeviceTokenStore())
            }
        #endif
        return SessionStore()
    }()

    @State private var timeZoneStore = AccountTimeZoneStore()
    @State private var settingsStore = AccountSettingsStore()
    /// A snapshot, taken again when the device's settings change: the
    /// autoupdating locale always equals itself, so with that one, text
    /// already on screen would keep the old clock.
    @State private var deviceLocale = Locale.current
    /// One monitor for the whole app: `NWPathMonitor` reports a device-wide
    /// condition, and a second instance would only duplicate its callbacks.
    @State private var monitor = NetworkMonitor()

    var body: some View {
        Group {
            if let mismatch = session.versionMismatch {
                VersionMismatchView(session: session, mismatch: mismatch)
            } else {
                sessionContent
            }
        }
        .themed()
        // A server can be updated, or rolled back, under a signed-in app.
        .task(id: VersionRead(isActive: scenePhase == .active, server: session.environment, reconnects: monitor.reconnectCount)) {
            if scenePhase == .active {
                await session.checkServerVersion()
            }
        }
        .task(id: session.state == .signedIn && scenePhase == .active) {
            if session.state == .signedIn, scenePhase == .active {
                await timeZoneStore.refresh(using: session.client)
            }
        }
        // The settings can be changed on the web while the app sits open, so they are
        // re-read whenever the app comes forward, and when a connection returns
        // in case that read is the one that failed.
        .task(id: SettingsRead(isActive: session.state == .signedIn && scenePhase == .active, reconnects: monitor.reconnectCount)) {
            if session.state == .signedIn, scenePhase == .active {
                await settingsStore.refresh(using: session.client)
            }
        }
        .task(id: WatchAnnouncement(isActive: scenePhase == .active, state: session.state)) {
            if scenePhase == .active, session.state != .restoring {
                PhoneWatchLink.shared.announceSignIn()
            }
        }
        .onReceive(NotificationCenter.default.publisher(for: NSLocale.currentLocaleDidChangeNotification)) { _ in
            deviceLocale = .current
        }
        .onAppear {
            monitor.start()
            session.restore()
        }
        .onOpenURL { url in
            Task { await session.handleIncomingURL(url) }
        }
        .onChange(of: session.state) { _, newState in
            // Don't let the next account inherit the previous one's day
            // boundaries or its settings, its bucket ids in the picker's recents, or — now that
            // TimeHex is on the Home Screen and the Lock Screen — its goals and
            // running flow.
            if newState == .signedOut {
                timeZoneStore.clear()
                settingsStore.clear()
                Task { await TrackingSync.signOut() }
            }
        }
    }

    @ViewBuilder
    private var sessionContent: some View {
        switch session.state {
        case .restoring:
            launchPlaceholder
        case .signedOut:
            SignInView(session: session)
        case let .awaitingEmailVerification(email):
            EmailVerificationView(session: session, email: email)
        case .signedIn:
            AppShell(session: session, timeZoneStore: timeZoneStore, settingsStore: settingsStore, monitor: monitor)
                .accountClock(settingsStore.clockFormat, device: deviceLocale)
        }
    }

    private struct VersionRead: Equatable {
        let isActive: Bool
        let server: APIEnvironment
        let reconnects: Int
    }

    private struct WatchAnnouncement: Equatable {
        let isActive: Bool
        let state: SessionStore.State
    }

    private struct SettingsRead: Equatable {
        let isActive: Bool
        let reconnects: Int
    }

    private var launchPlaceholder: some View {
        ZStack {
            Theme.Colors.shell.ignoresSafeArea()
            Text("TimeHex")
                .font(Theme.Typography.title)
                .foregroundStyle(Theme.Colors.primary)
        }
    }
}

#Preview {
    RootView()
}
