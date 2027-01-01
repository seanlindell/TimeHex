//
//  ServerPickerView.swift
//  TimeHex
//

import SwiftUI

/// Points the app at a TimeHex server: the hosted one, or a self-hosted
/// instance.
///
/// Reachable from the sign-in screen (you have to choose the server *before*
/// you have an account on it) and from Settings (to see which one you're on,
/// and to move). Both present it as a sheet, so it owns its own dismissal.
struct ServerPickerView: View {
    let session: SessionStore

    @Environment(\.dismiss) private var dismiss

    @State private var address = ""
    @State private var status: Status = .idle
    /// The server a confirmed switch would move to. Non-nil while the
    /// sign-you-out confirmation is on screen.
    @State private var pendingSwitch: APIEnvironment?
    @FocusState private var isAddressFocused: Bool

    private enum Status: Equatable {
        case idle
        case checking
        case failed(String)
    }

    var body: some View {
        NavigationStack {
            ThemedForm {
                Section {
                    LabeledContent("Connected to", value: session.environment.displayName)
                    Text(session.environment.summary)
                        .font(Theme.Typography.footnote)
                        .foregroundStyle(Theme.Colors.muted)
                } header: {
                    SectionHeading(title: "Current server")
                }

                Section {
                    VStack(alignment: .leading, spacing: 6) {
                        Text("Server address")
                            .font(Theme.Typography.footnoteStrong)
                            .foregroundStyle(Theme.Colors.text)
                        TextField("timehex.example.com", text: $address)
                            .textContentType(.URL)
                            .keyboardType(.URL)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .focused($isAddressFocused)
                            .submitLabel(.go)
                            .onSubmit { attemptSwitch() }
                            .disabled(isBusy)
                    }

                    if case let .failed(message) = status {
                        Text(message)
                            .font(Theme.Typography.footnote)
                            .foregroundStyle(Theme.Colors.error)
                            .accessibilityAddTraits(.isStaticText)
                    }

                    Button(action: attemptSwitch) {
                        HStack {
                            Text("Use this server")
                            if isBusy {
                                Spacer()
                                ProgressView()
                            }
                        }
                    }
                    .disabled(isBusy || address.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                } header: {
                    SectionHeading(title: "Self-hosted server")
                } footer: {
                    SectionFooter {
                        Text(
                            """
                            Enter the address of a TimeHex instance you run. \
                            HTTPS is required unless the server is on your local network. \
                            Switching servers signs you out of this one.
                            """
                        )
                    }
                }

                if session.environment.isCustom {
                    Section {
                        Button("Use \(APIEnvironment.builtIn.displayName)") {
                            // No probe: the built-in address is the one this
                            // build was compiled against.
                            requestSwitch(to: .builtIn)
                        }
                        .foregroundStyle(Theme.Colors.primary)
                        .disabled(isBusy)
                    }
                }
            }
            .navigationTitle("Server")
            .navigationBarTitleDisplayMode(.inline)
            // Disabling Done is not enough on its own: a sheet can also be
            // swiped away, and this screen's work outlives its view. Someone
            // who flicked the sheet down mid-probe would be moved to another
            // server — and signed out of this one — with nothing on screen
            // that explains it.
            .interactiveDismissDisabled(isBusy)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Done") { dismiss() }
                        .disabled(isBusy)
                }
            }
            .confirmationDialog(
                "Switch servers?",
                isPresented: isConfirmingSwitch,
                titleVisibility: .visible,
                presenting: pendingSwitch
            ) { target in
                Button("Switch and sign out", role: .destructive) { change(to: target) }
                Button("Cancel", role: .cancel) { pendingSwitch = nil }
            } message: { target in
                Text(
                    """
                    You're signed in to \(session.environment.displayName). \
                    Moving to \(target.displayName) signs you out of it.
                    """
                )
            }
        }
    }

    private var isBusy: Bool {
        status == .checking
    }

    private var isConfirmingSwitch: Binding<Bool> {
        Binding(
            get: { pendingSwitch != nil },
            set: { isPresented in
                if !isPresented {
                    pendingSwitch = nil
                }
            }
        )
    }

    /// Validates, then proves the address is a TimeHex server before anything
    /// is persisted — a typo shouldn't be discovered as a failed sign-in later.
    private func attemptSwitch() {
        isAddressFocused = false

        let url: URL
        do {
            url = try ServerAddress.normalize(address)
        } catch let error as ServerAddress.Invalid {
            status = .failed(error.message)
            return
        } catch {
            status = .failed(ServerAddress.Invalid.malformed.message)
            return
        }

        Task {
            status = .checking
            let outcome = await ServerProbe().check(url)
            guard case .reachable = outcome else {
                status = .failed(outcome.message)
                return
            }
            status = .idle
            requestSwitch(to: .custom(url))
        }
    }

    /// Confirms first when there is a session to lose. Both entry points go
    /// through here, so returning to the default can't sign someone out
    /// silently either.
    private func requestSwitch(to environment: APIEnvironment) {
        if session.state == .signedIn || session.state.isAwaitingVerification {
            pendingSwitch = environment
        } else {
            change(to: environment)
        }
    }

    private func change(to environment: APIEnvironment) {
        pendingSwitch = nil
        Task {
            status = .checking
            await session.changeServer(to: environment)
            status = .idle
            dismiss()
        }
    }
}

private extension SessionStore.State {
    var isAwaitingVerification: Bool {
        if case .awaitingEmailVerification = self {
            return true
        }
        return false
    }
}

#Preview {
    ServerPickerView(session: SessionStore(tokenStore: InMemoryDeviceTokenStore()))
}
