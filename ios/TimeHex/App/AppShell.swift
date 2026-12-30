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
    private enum Tab: Hashable { case track, goals, history, settings }
    @State private var selection = Tab.track
    @Environment(\.scenePhase) private var scenePhase

    private var visibleHistoryRevision: Int? {
        selection == .history ? trackingStore.changeCount : nil
    }

    static func opensTrack(_ url: URL) -> Bool {
        url.scheme == "timehex" && url.host == "track"
    }

    let session: SessionStore
    @Bindable var timeZoneStore: AccountTimeZoneStore
    let clockStore: AccountClockStore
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
    @State private var isVerificationScreenVisible = false

    init(session: SessionStore, timeZoneStore: AccountTimeZoneStore, clockStore: AccountClockStore, monitor: NetworkMonitor) {
        self.session = session
        self.timeZoneStore = timeZoneStore
        self.clockStore = clockStore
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
        TabView(selection: $selection) {
            TrackView(
                store: trackingStore,
                timeZoneStore: timeZoneStore,
                clockStore: clockStore,
                monitor: monitor,
                bucketStore: bucketStore,
                tagStore: tagStore,
                goalStore: goalManagementStore,
                session: session
            )
            .tag(Tab.track)
            .tabItem { Label("Track", systemImage: "play.circle") }

            GoalsView(
                store: goalStore,
                goalStore: goalManagementStore,
                timeZoneStore: timeZoneStore,
                monitor: monitor
            )
            .tag(Tab.goals)
            .tabItem { Label("Goals", systemImage: "target") }

            HistoryView(
                store: historyStore,
                trackingRevision: visibleHistoryRevision,
                session: session,
                timeZoneStore: timeZoneStore,
                monitor: monitor,
                goalStore: goalManagementStore
            )
            .tag(Tab.history)
            .tabItem { Label("History", systemImage: "calendar") }

            SettingsTab(
                session: session,
                timeZoneStore: timeZoneStore,
                clockStore: clockStore,
                bucketStore: bucketStore,
                tagStore: tagStore,
                goalStore: goalManagementStore,
                isVerificationScreenVisible: $isVerificationScreenVisible
            )
            .tag(Tab.settings)
            .tabItem { Label("Settings", systemImage: "gearshape") }
        }
        .onOpenURL {
            if Self.opensTrack($0) {
                selection = .track
            }
        }
        .tint(Theme.Colors.primary)
        .timezoneMismatchPrompt(store: timeZoneStore, client: session.client)
        // All goal lists and editors push onto a tab's stack and share one store.
        .alert("Couldn't do that", isPresented: goalManagementStore.actionErrorBinding) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(goalManagementStore.actionError ?? "")
        }
        .alert("Email verification", isPresented: verificationFeedbackIsPresented) {
            Button("OK") { session.clearVerificationFeedback() }
        } message: {
            Text(session.verificationError ?? session.verificationNotice ?? "")
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active {
                Task { await historyStore.refreshIfVisible(trackingRevision: visibleHistoryRevision) }
            }
        }
        .onChange(of: monitor.reconnectCount) { _, _ in
            Task { await historyStore.refreshIfVisible(trackingRevision: visibleHistoryRevision) }
        }
        // The server cuts today's entries to what the setting says today owns.
        .onChange(of: clockStore.entryFillType) { _, _ in
            Task { await trackingStore.refresh() }
        }
        // Catalog changes in Settings also affect the cached tabs.
        //
        // History is in that list because these writes reach further back than
        // today: an override rewrites one past day's percentage, and a
        // permanent bucket delete removes its entries from every day in the
        // calendar and the heatmap.
        .onChange(of: catalog.value) { _, _ in
            Task {
                await trackingStore.load()
                await goalStore.load()
                await historyStore.refreshIfVisible(trackingRevision: visibleHistoryRevision)
                // The goal editor picks buckets out of this store, and it
                // loads once — so without this a bucket added or renamed
                // elsewhere never reaches the picker.
                await goalManagementStore.load()
            }
        }
    }

    private var verificationFeedbackIsPresented: Binding<Bool> {
        Binding(
            get: {
                !isVerificationScreenVisible
                    && (session.verificationError != nil || session.verificationNotice != nil)
            },
            set: { isPresented in
                if !isPresented {
                    session.clearVerificationFeedback()
                }
            }
        )
    }
}

/// Settings, and the home of the M6 management screens: everything that
/// reshapes the account rather than recording a day.
private struct SettingsTab: View {
    let session: SessionStore
    @Bindable var timeZoneStore: AccountTimeZoneStore
    let clockStore: AccountClockStore
    let bucketStore: BucketManagementStore
    let tagStore: TagManagementStore
    let goalStore: GoalManagementStore
    @Binding var isVerificationScreenVisible: Bool

    @State private var timezoneFailed = false
    @State private var isSigningOut = false
    @State private var isShowingServerPicker = false
    @State private var accountStatus: AccountStatus = .loading

    private enum AccountStatus {
        case loading
        case loaded(email: String, isVerified: Bool)
        case failed
    }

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
                            Task { timezoneFailed = await !timeZoneStore.adoptDeviceTimeZone(using: session.client) }
                        }
                        .disabled(timeZoneStore.isUpdating)
                        if timezoneFailed {
                            Text("Couldn’t update timezone. Please try again.").foregroundStyle(Theme.Colors.danger)
                        }
                    }
                }

                Section {
                    Button {
                        isShowingServerPicker = true
                    } label: {
                        LabeledContent("Server", value: session.environment.displayName)
                    }
                    .tint(Theme.Colors.label)
                } header: {
                    Text("Server")
                } footer: {
                    Text(
                        session.environment.isCustom
                            ? "\(session.environment.summary) This account and everything on these tabs live there."
                            : "\(session.environment.summary) Tap to point the app at an instance you run."
                    )
                }

                SafariExtensionSection()

                Section("Account") {
                    switch accountStatus {
                    case let .loaded(email, false):
                        NavigationLink {
                            EmailVerificationView(session: session, email: email, context: .settings)
                                .onAppear { isVerificationScreenVisible = true }
                                .onDisappear {
                                    isVerificationScreenVisible = false
                                    session.clearVerificationFeedback()
                                    Task { await loadAccountStatus(showLoading: false) }
                                }
                        } label: {
                            Label("Verify email", systemImage: "envelope.badge")
                        }
                    case .loaded(_, true):
                        Label("Email verified", systemImage: "checkmark.circle.fill")
                            .foregroundStyle(Theme.Colors.primary)
                    case .loading:
                        ProgressView()
                            .accessibilityLabel("Loading account status")
                    case .failed:
                        Button {
                            Task { await loadAccountStatus() }
                        } label: {
                            Label("Retry account status", systemImage: "arrow.clockwise")
                        }
                    }

                    // Outside the switch: deleting must stay reachable whatever
                    // the status request did.
                    NavigationLink {
                        AccountDeletionView(session: session)
                    } label: {
                        Label("Delete account", systemImage: "trash")
                            .foregroundStyle(Theme.Colors.danger)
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
            .sheet(isPresented: $isShowingServerPicker) {
                ServerPickerView(session: session)
            }
            .task { await loadAccountStatus() }
            .onChange(of: session.emailVerificationRevision) { _, _ in
                guard !isVerificationScreenVisible else { return }
                if case let .loaded(email, _) = accountStatus {
                    accountStatus = .loaded(email: email, isVerified: true)
                } else {
                    Task { await loadAccountStatus() }
                }
            }
        }
    }

    private func loadAccountStatus(showLoading: Bool = true) async {
        if showLoading {
            accountStatus = .loading
        }
        guard let settings = await clockStore.refresh(using: session.client) else {
            accountStatus = .failed
            return
        }
        accountStatus = .loaded(email: settings.email, isVerified: settings.emailVerified)
    }
}
