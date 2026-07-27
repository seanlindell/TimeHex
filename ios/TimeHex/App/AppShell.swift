//
//  AppShell.swift
//  TimeHex
//

import SwiftUI

/// The signed-in tab shell.
///
/// Tabs are the four surfaces the roadmap builds toward: Track (M3), Goals and
/// History (M4), Settings (M6). Everything except Settings is a placeholder at
/// this milestone — the shell, theming, and timezone plumbing are what M2 ships.
struct AppShell: View {
    let session: SessionStore
    @Bindable var timeZoneStore: AccountTimeZoneStore

    var body: some View {
        TabView {
            PlaceholderTab(
                title: "Track",
                systemImage: "play.circle",
                detail: "Start and stop flows here. Arriving in iOS M3."
            )
            .tabItem { Label("Track", systemImage: "play.circle") }

            PlaceholderTab(
                title: "Goals",
                systemImage: "target",
                detail: "Today's goal progress. Arriving in iOS M4."
            )
            .tabItem { Label("Goals", systemImage: "target") }

            PlaceholderTab(
                title: "History",
                systemImage: "calendar",
                detail: "Past days and totals. Arriving in iOS M4."
            )
            .tabItem { Label("History", systemImage: "calendar") }

            SettingsTab(session: session, timeZoneStore: timeZoneStore)
                .tabItem { Label("Settings", systemImage: "gearshape") }
        }
        .tint(Theme.Colors.primary)
        .timezoneMismatchPrompt(store: timeZoneStore, client: session.client)
    }
}

/// Stand-in for a tab whose screen lands in a later milestone.
private struct PlaceholderTab: View {
    let title: String
    let systemImage: String
    let detail: String

    var body: some View {
        NavigationStack {
            ContentUnavailableView {
                Label(title, systemImage: systemImage)
            } description: {
                Text(detail)
            }
            .navigationTitle(title)
        }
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
