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
    /// One monitor for the whole app: `NWPathMonitor` reports a device-wide
    /// condition, and a second instance would only duplicate its callbacks.
    @State private var monitor = NetworkMonitor()

    var body: some View {
        Group {
            switch session.state {
            case .restoring:
                launchPlaceholder
            case .signedOut:
                SignInView(session: session)
            case let .awaitingEmailVerification(email):
                EmailVerificationView(session: session, email: email)
            case .signedIn:
                AppShell(session: session, timeZoneStore: timeZoneStore, monitor: monitor)
            }
        }
        .task(id: session.state == .signedIn && scenePhase == .active) {
            if session.state == .signedIn, scenePhase == .active {
                // On its own, so that a slow answer to either delays neither.
                Task { await FlowPushRegistrar.shared.reconcile() }
                await timeZoneStore.refresh(using: session.client)
            }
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
            // boundaries, its bucket ids in the picker's recents, or — now that
            // TimeHex is on the Home Screen and the Lock Screen — its goals and
            // running flow.
            if newState == .signedOut {
                timeZoneStore.clear()
                Task { await TrackingSync.signOut() }
            }
        }
    }

    private var launchPlaceholder: some View {
        ZStack {
            Theme.Colors.background.ignoresSafeArea()
            Text("TimeHex")
                .font(.largeTitle.bold())
                .foregroundStyle(Theme.Colors.primary)
        }
    }
}

#Preview {
    RootView()
}
