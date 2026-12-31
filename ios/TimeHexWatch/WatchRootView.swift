//
//  WatchRootView.swift
//  TimeHexWatch
//

import SwiftUI

struct WatchRootView: View {
    let session: WatchSession
    let phone: PhoneLink
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        content
            // Someone who was sent to the iPhone to sign in raises the wrist
            // again to see whether it worked.
            .onChange(of: scenePhase) { _, phase in
                if phase == .active {
                    Task { await session.askPhoneIfNeeded() }
                }
            }
    }

    @ViewBuilder
    private var content: some View {
        switch session.state {
        case .connecting:
            ProgressView("Connecting to iPhone…")
        case let .signedIn(owner):
            if let client = session.client {
                WatchHomeView(client: client, onFlowChanged: phone.flowChanged)
                    // New stores for a new sign-in, so nothing of the last
                    // account stays on screen.
                    .id(owner)
            }
        case let .signedOut(reason):
            WatchSignedOutView(reason: reason) { await session.tryAgain() }
        }
    }
}

/// The two screens of a signed-in watch, one above the other.
struct WatchHomeView: View {
    private enum Page: Hashable { case timer, day }

    @State private var page = Page.timer
    @State private var timerStore: WatchTimerStore
    @State private var dayStore: WatchDayStore
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.locale) private var deviceLocale

    init(client: APIClient, onFlowChanged: @escaping () -> Void) {
        _timerStore = State(initialValue: WatchTimerStore(client: client, onFlowChanged: onFlowChanged))
        _dayStore = State(initialValue: WatchDayStore(client: client))
    }

    var body: some View {
        if let mismatch = timerStore.versionMismatch {
            WatchMessageView(
                title: mismatch.title,
                message: mismatch.message(server: timerStore.serverName),
                symbol: "arrow.down.circle",
                actionTitle: "Check again"
            ) { await timerStore.refresh() }
        } else {
            TabView(selection: $page) {
                NavigationStack {
                    WatchTimerView(store: timerStore)
                }
                .tag(Page.timer)

                NavigationStack {
                    WatchDayView(store: dayStore)
                }
                .environment(\.locale, dayStore.clockFormat.locale(from: deviceLocale))
                .tag(Page.day)
            }
            .tabViewStyle(.verticalPage)
            // The timer and the day can change on any other device, so both
            // are read again each time the wrist comes up.
            .task(id: scenePhase) {
                if scenePhase == .active {
                    await timerStore.refresh()
                }
            }
            .task(id: DayRead(isActive: scenePhase == .active, day: dayStore.dayKey, changes: timerStore.changeCount)) {
                if scenePhase == .active {
                    await dayStore.load()
                }
            }
        }
    }

    private struct DayRead: Equatable {
        let isActive: Bool
        let day: String
        let changes: Int
    }
}

struct WatchSignedOutView: View {
    let reason: WatchSession.Reason
    let onTryAgain: () async -> Void

    var body: some View {
        WatchMessageView(
            title: title,
            message: message,
            symbol: "iphone",
            actionTitle: "Try again",
            action: onTryAgain
        )
    }

    private var title: String {
        switch reason {
        case .phoneUnreachable: "iPhone not found"
        case .phoneSignedOut, .tokenRejected: "Sign in on iPhone"
        }
    }

    private var message: String {
        switch reason {
        case .phoneUnreachable:
            "The watch signs in through TimeHex on your iPhone. Bring it closer, or open TimeHex there."
        case .phoneSignedOut:
            "Open TimeHex on your iPhone and sign in. The watch follows by itself."
        case .tokenRejected:
            "Your session has expired. Open TimeHex on your iPhone and sign in again."
        }
    }
}

/// A full screen with something to say and one thing to do about it.
struct WatchMessageView: View {
    let title: String
    let message: String
    let symbol: String
    let actionTitle: String
    let action: () async -> Void

    var body: some View {
        ScrollView {
            VStack(spacing: 8) {
                Image(systemName: symbol)
                    .font(.title2)
                    .foregroundStyle(Theme.Colors.primary)
                    .accessibilityHidden(true)
                Text(title)
                    .font(.headline)
                    .accessibilityAddTraits(.isHeader)
                Text(message)
                    .font(.footnote)
                    .foregroundStyle(Theme.Colors.secondaryLabel)
                Button(actionTitle) {
                    Task { await action() }
                }
                .padding(.top, 4)
            }
            .multilineTextAlignment(.center)
            .padding(.horizontal, 4)
        }
    }
}

#Preview("Signed out") {
    WatchSignedOutView(reason: .phoneSignedOut) {}
}
