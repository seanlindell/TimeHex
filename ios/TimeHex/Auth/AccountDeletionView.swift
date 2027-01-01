//
//  AccountDeletionView.swift
//  TimeHex
//

import SwiftUI

/// Permanently deletes the account, from Settings. App Review requires it in
/// the app because the app can create accounts (guideline 5.1.1(v)).
struct AccountDeletionView: View {
    let session: SessionStore

    @State private var store: AccountDeletionStore
    @State private var input = ""
    @State private var isConfirming = false
    @FocusState private var isInputFocused: Bool

    init(session: SessionStore) {
        self.session = session
        _store = State(initialValue: AccountDeletionStore(session: session))
    }

    var body: some View {
        ThemedForm {
            Section {
                Text(
                    """
                    This permanently deletes your account on \(session.environment.displayName) and everything in it: \
                    entries, buckets, goals, tags, reports and API keys. You can't undo it.
                    """
                )
            }

            switch store.confirmation {
            case .loading:
                ProgressView()
                    .frame(maxWidth: .infinity)
                    .accessibilityLabel("Loading your account")
            case .password:
                Section(heading: "Confirm your password") {
                    SecureField("Password", text: $input)
                        .textContentType(.password)
                        .focused($isInputFocused)
                        .submitLabel(.done)
                }
                deleteSection
            case .emailedCode:
                codeSection
                deleteSection
            case .unavailable:
                Section {
                    Text(
                        """
                        Your account has no password, so deleting it is confirmed with an emailed code, and this \
                        server isn't set up to send email. Ask its administrator to delete the account.
                        """
                    )
                }
            case let .failed(message):
                Section {
                    Text(message).foregroundStyle(Theme.Colors.error)
                    Button("Try again") { Task { await store.load() } }
                        .foregroundStyle(Theme.Colors.primary)
                }
            }
        }
        .navigationTitle("Delete account")
        .navigationBarTitleDisplayMode(.inline)
        // Leaving mid-request would hide why it was refused.
        .navigationBarBackButtonHidden(store.isDeleting)
        .task {
            if store.confirmation == .loading {
                await store.load()
            }
        }
    }

    private var codeSection: some View {
        Section {
            Button {
                Task { await store.sendCode() }
            } label: {
                HStack {
                    Text(store.hasSentCode ? "Email me another code" : "Email me a confirmation code")
                    if store.isSendingCode {
                        Spacer()
                        ProgressView()
                    }
                }
            }
            .disabled(store.isSendingCode || store.isDeleting)

            TextField("Confirmation code", text: $input)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .focused($isInputFocused)
                .submitLabel(.done)
        } header: {
            SectionHeading(title: "Confirm by email")
        } footer: {
            SectionFooter {
                Text(
                    store.hasSentCode
                        ? "We sent a code to your account's email address. It works for one hour."
                        : "Your account has no password, so we email you a code to confirm it's you."
                )
            }
        }
    }

    private var deleteSection: some View {
        Section {
            Button(role: .destructive) {
                isInputFocused = false
                isConfirming = true
            } label: {
                HStack {
                    Text("Delete account")
                    if store.isDeleting {
                        Spacer()
                        ProgressView()
                    }
                }
            }
            .foregroundStyle(Theme.Colors.error)
            .disabled(store.proof(from: input) == nil || store.isDeleting)
            .confirmationDialog("Delete your account?", isPresented: $isConfirming, titleVisibility: .visible) {
                Button("Delete account", role: .destructive) {
                    Task { await store.delete(confirmedBy: input) }
                }
            } message: {
                Text("Your account and all of its data will be permanently deleted.")
            }
        } footer: {
            SectionFooter {
                if let error = store.error {
                    Text(error).foregroundStyle(Theme.Colors.error)
                }
            }
        }
    }
}

#Preview {
    NavigationStack {
        AccountDeletionView(session: SessionStore(tokenStore: InMemoryDeviceTokenStore()))
    }
}
