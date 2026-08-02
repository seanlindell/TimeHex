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

    /// The management stores (M6) live here too, and for one more reason: what
    /// they change — a bucket's name, a goal's window — is cached by the stores
    /// above. `CatalogRevision` is the one signal between them, watched on the
    /// `TabView` below.
    @State private var catalog = CatalogRevision()
    @State private var bucketStore: BucketManagementStore
    @State private var tagStore: TagManagementStore
    @State private var goalManagementStore: GoalManagementStore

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

        // Built against a local revision rather than `catalog`, which isn't
        // readable until `self` is initialized; `@State`'s initial value is
        // this same object.
        let catalog = CatalogRevision()
        _catalog = State(initialValue: catalog)
        _bucketStore = State(
            initialValue: BucketManagementStore(client: session.client, connectivity: monitor, catalog: catalog)
        )
        _tagStore = State(
            initialValue: TagManagementStore(client: session.client, connectivity: monitor, catalog: catalog)
        )
        _goalManagementStore = State(
            initialValue: GoalManagementStore(client: session.client, connectivity: monitor, catalog: catalog)
        )
    }

    var body: some View {
        TabView {
            TrackView(
                store: trackingStore,
                timeZoneStore: timeZoneStore,
                monitor: monitor,
                bucketStore: bucketStore,
                tagStore: tagStore,
                goalStore: goalManagementStore,
                session: session
            )
            .tabItem { Label("Track", systemImage: "play.circle") }

            GoalsView(
                store: goalStore,
                goalStore: goalManagementStore,
                timeZoneStore: timeZoneStore,
                monitor: monitor
            )
            .tabItem { Label("Goals", systemImage: "target") }

            HistoryView(
                store: historyStore,
                session: session,
                timeZoneStore: timeZoneStore,
                monitor: monitor,
                goalStore: goalManagementStore
            )
            .tabItem { Label("History", systemImage: "calendar") }

            SettingsTab(
                session: session,
                timeZoneStore: timeZoneStore,
                bucketStore: bucketStore,
                tagStore: tagStore,
                goalStore: goalManagementStore
            )
            .tabItem { Label("Settings", systemImage: "gearshape") }
        }
        .tint(Theme.Colors.primary)
        .timezoneMismatchPrompt(store: timeZoneStore, client: session.client)
        // Buckets, tags, and goals are read once per launch by the tabs above,
        // so a change made in Settings has to be pushed at them — otherwise a
        // renamed bucket keeps its old name on the Track tab all session.
        //
        // History is in that list because these writes reach further back than
        // today: an override rewrites one past day's percentage, and a
        // permanent bucket delete removes its entries from every day in the
        // calendar and the heatmap.
        .onChange(of: catalog.value) { _, _ in
            Task {
                await trackingStore.load()
                await goalStore.load()
                await historyStore.reload()
                // The goal editor picks buckets out of this store, and it
                // loads once — so without this a bucket added or renamed
                // elsewhere never reaches the picker.
                await goalManagementStore.load()
            }
        }
    }
}

/// Settings, and the home of the M6 management screens: everything that
/// reshapes the account rather than recording a day.
private struct SettingsTab: View {
    let session: SessionStore
    @Bindable var timeZoneStore: AccountTimeZoneStore
    let bucketStore: BucketManagementStore
    let tagStore: TagManagementStore
    let goalStore: GoalManagementStore

    @State private var isSigningOut = false

    var body: some View {
        NavigationStack {
            List {
                Section("Manage") {
                    NavigationLink {
                        BucketManagementView(store: bucketStore)
                    } label: {
                        Label("Buckets", systemImage: "square.grid.2x2")
                    }
                    NavigationLink {
                        TagManagementView(store: tagStore)
                    } label: {
                        Label("Tags", systemImage: "tag")
                    }
                    NavigationLink {
                        GoalManagementView(store: goalStore, timeZone: timeZoneStore.timeZone)
                    } label: {
                        Label("Goals", systemImage: "target")
                    }
                }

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
