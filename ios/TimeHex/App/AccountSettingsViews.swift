//
//  AccountSettingsViews.swift
//  TimeHex
//

import SwiftUI

/// The clock and the Entry Day Ownership (#384). A choice is saved as it is
/// made; one the server didn't take goes back, and `saveError` says why.
struct TimeTrackingSection: View {
    let store: AccountSettingsStore
    let client: APIClient
    @Binding var saveError: String?

    var body: some View {
        if let settings = store.shown {
            Section {
                // A server that sends no clock would ignore a change to it.
                if let clock = settings.clockFormat {
                    Picker("Clock", selection: binding(clock, change: UserSettings.Change.clockFormat)) {
                        ForEach(ClockFormat.allCases, id: \.self) { Text($0.label).tag($0) }
                    }
                }
                Picker("Entry Day Ownership", selection: binding(settings.entryFillType, change: UserSettings.Change.entryFillType)) {
                    ForEach(UserSettings.EntryFillType.allCases, id: \.self) { Text($0.label).tag($0) }
                }
                .pickerStyle(.navigationLink)
            } header: {
                SectionHeading(title: "Time tracking")
            } footer: {
                SectionFooter {
                    if settings.clockFormat != nil {
                        Text("Automatic shows times of day the way this device does.")
                    }
                }
            }
            .disabled(store.saving != nil)
        }
    }

    private func binding<Value: Equatable>(_ value: Value, change: @escaping (Value) -> UserSettings.Change) -> Binding<Value> {
        Binding(
            get: { value },
            set: { new in
                guard new != value else { return }
                Task {
                    let outcome = await store.save(change(new), using: client)
                    saveError = outcome.success ? nil : outcome.message
                }
            }
        )
    }
}

/// Renames the account. Stays open on a failed save, so what was typed isn't lost.
struct UsernameEditorSheet: View {
    let stored: String
    let onSave: (String) async -> ActionOutcome

    @State private var username: String
    @State private var isSaving = false
    @State private var saveError: String?
    @Environment(\.dismiss) private var dismiss

    init(stored: String, onSave: @escaping (String) async -> ActionOutcome) {
        self.stored = stored
        self.onSave = onSave
        _username = State(initialValue: stored)
    }

    private var trimmed: String {
        username.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private var canSave: Bool {
        !isSaving && !trimmed.isEmpty && trimmed != stored && !IdentityFields.nameTooLong(username)
    }

    var body: some View {
        NavigationStack {
            ThemedForm {
                Section {
                    TextField("Username", text: $username)
                        .textContentType(.name)
                        .submitLabel(.done)
                        .onSubmit(save)
                } footer: {
                    SectionFooter {
                        if let saveError {
                            Text(saveError).foregroundStyle(Theme.Colors.error)
                        } else if IdentityFields.nameTooLong(username) {
                            Text("Use at most 255 characters.").foregroundStyle(Theme.Colors.error)
                        }
                    }
                }
            }
            .disabled(isSaving)
            .navigationTitle("Username")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                        .disabled(isSaving)
                }
                ToolbarItem(placement: .confirmationAction) {
                    if isSaving {
                        ProgressView()
                    } else {
                        Button("Save", action: save)
                            .disabled(!canSave)
                    }
                }
            }
        }
        .interactiveDismissDisabled(isSaving)
    }

    private func save() {
        guard canSave else { return }
        isSaving = true
        saveError = nil
        Task {
            let outcome = await onSave(trimmed)
            isSaving = false
            if outcome.success {
                dismiss()
            } else {
                saveError = outcome.message
                AccessibilityNotification.Announcement(outcome.message).post()
            }
        }
    }
}

/// Every timezone the server knows, searchable. Picking one goes back to
/// Settings, which saves it.
struct TimezonePickerView: View {
    let store: AccountTimeZoneStore
    let client: APIClient
    let onSelect: (String) -> Void

    @State private var options: [TimezoneOption] = []
    @State private var loadError: APIError?
    @State private var query = ""
    @State private var searching = false
    @Environment(\.dismiss) private var dismiss

    /// Zones whose name holds what was typed. `New York` finds `America/New_York`.
    static func matches(_ options: [TimezoneOption], query: String) -> [TimezoneOption] {
        func spaced(_ text: String) -> String {
            text.replacingOccurrences(of: "_", with: " ").trimmingCharacters(in: .whitespaces)
        }
        let wanted = spaced(query)
        return wanted.isEmpty ? options : options.filter { spaced($0.name).localizedStandardContains(wanted) }
    }

    var body: some View {
        let matches = Self.matches(store.selectable(options), query: query)
        ThemedList {
            ForEach(matches) { option in
                Button {
                    // Left active, the search bar stays on screen over Settings.
                    searching = false
                    dismiss()
                    if option.name != store.accountTimeZoneName {
                        onSelect(option.name)
                    }
                } label: {
                    row(option)
                }
                .tint(Theme.Colors.highlighted)
                .accessibilityAddTraits(option.name == store.accountTimeZoneName ? .isSelected : [])
            }
        }
        .overlay {
            if options.isEmpty {
                loadStatus
            } else if matches.isEmpty {
                ContentUnavailableView.search(text: query)
            }
        }
        .searchable(
            text: $query,
            isPresented: $searching,
            placement: .navigationBarDrawer(displayMode: .always),
            prompt: "Find a timezone"
        )
        .autocorrectionDisabled()
        .navigationTitle("Timezone")
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
    }

    private func row(_ option: TimezoneOption) -> some View {
        HStack {
            Text(option.name)
            Spacer()
            if option.name == store.accountTimeZoneName {
                Image(systemName: "checkmark")
                    .foregroundStyle(Theme.Colors.primary)
                    .accessibilityHidden(true)
            }
        }
        .contentShape(Rectangle())
    }

    @ViewBuilder
    private var loadStatus: some View {
        if let loadError {
            ContentUnavailableView {
                Label("Couldn't load timezones", systemImage: "exclamationmark.triangle")
            } description: {
                Text(loadError.userMessage)
            } actions: {
                Button("Retry") { Task { await load() } }
            }
        } else {
            ProgressView()
                .accessibilityLabel("Loading timezones")
        }
    }

    private func load() async {
        guard options.isEmpty else { return }
        loadError = nil
        do {
            options = try await client.timezoneOptions()
        } catch is CancellationError {
            // The screen was left; the next visit loads again.
        } catch {
            loadError = error as? APIError ?? .transport(code: .unknown)
        }
    }
}
