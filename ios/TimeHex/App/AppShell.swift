//
//  AppShell.swift
//  TimeHex
//

import SwiftUI

/// The signed-in tab shell.
///
/// Tabs are the four surfaces the roadmap builds toward: Track (M3), Goals and
/// History (M4), Settings (M6, still minimal).
struct AppShell: View {
    let session: SessionStore
    @Bindable var timeZoneStore: AccountTimeZoneStore
    let monitor: NetworkMonitor

    /// Stores are owned here rather than inside their screens so switching tabs
    /// doesn't throw away loaded data and refetch it — `record/days` in
    /// particular is expensive enough that a tab switch shouldn't trigger it.
    @State private var trackingStore: TrackingStore
    @State private var goalStore: GoalProgressStore
    @State private var historyStore: HistoryStore

    init(session: SessionStore, timeZoneStore: AccountTimeZoneStore, monitor: NetworkMonitor) {
        self.session = session
        self.timeZoneStore = timeZoneStore
        self.monitor = monitor
        _trackingStore = State(
            initialValue: TrackingStore(client: session.client, connectivity: monitor)
        )
        _goalStore = State(
            initialValue: GoalProgressStore(client: session.client, connectivity: monitor)
        )
        _historyStore = State(
            initialValue: HistoryStore(
                client: session.client,
                connectivity: monitor,
                timeZone: timeZoneStore.timeZone
            )
        )
    }

    var body: some View {
        TabView {
            TrackView(
                store: trackingStore,
                timeZoneStore: timeZoneStore,
                monitor: monitor,
                environment: session.client.environment,
                session: session
            )
            .tabItem { Label("Track", systemImage: "play.circle") }

            GoalsView(store: goalStore, timeZoneStore: timeZoneStore, monitor: monitor)
                .tabItem { Label("Goals", systemImage: "target") }

            HistoryView(
                store: historyStore,
                session: session,
                timeZoneStore: timeZoneStore,
                monitor: monitor
            )
            .tabItem { Label("History", systemImage: "calendar") }

            SettingsTab(session: session, timeZoneStore: timeZoneStore)
                .tabItem { Label("Settings", systemImage: "gearshape") }
        }
        .tint(Theme.Colors.primary)
        .timezoneMismatchPrompt(store: timeZoneStore, client: session.client)
    }
}

/// Minimal settings: enough to prove the session round-trip (sign out revokes
/// the device token server-side) and to show which timezone day math uses.
private struct SettingsTab: View {
    let session: SessionStore
    @Bindable var timeZoneStore: AccountTimeZoneStore

    @State private var isSigningOut = false

    var body: some View {
        NavigationStack {
            List {
                Section("Timezone") {
                    LabeledContent("Account", value: timeZoneStore.accountTimeZoneName ?? "Not set")
                    LabeledContent("This device", value: timeZoneStore.deviceTimeZoneName)

                    if timeZoneStore.hasMismatch {
                        Button("Use this device's timezone") {
                            Task { await timeZoneStore.adoptDeviceTimeZone(using: session.client) }
                        }
                        .disabled(timeZoneStore.isUpdating)
                    }
                }

                Section {
                    Button(role: .destructive) {
                        isSigningOut = true
                        Task {
                            await session.signOut()
                            isSigningOut = false
                        }
                    } label: {
                        HStack {
                            Text("Sign out")
                            if isSigningOut {
                                Spacer()
                                ProgressView()
                            }
                        }
                    }
                    .disabled(isSigningOut)
                } footer: {
                    Text("Signing out revokes this device's token on the server.")
                }
            }
            .navigationTitle("Settings")
        }
    }
}
