//
//  VersionMismatchView.swift
//  TimeHex
//

import SwiftUI

/// Stands in for the whole app while it and the server don't fit: before
/// sign-in as well as after, because requests would fail one at a time, or
/// worse, succeed and mean something else.
struct VersionMismatchView: View {
    let session: SessionStore
    let mismatch: VersionMismatch

    @State private var isChecking = false
    @State private var isShowingServerPicker = false

    var body: some View {
        ScrollView {
            VStack(spacing: 24) {
                Image(systemName: "arrow.down.circle")
                    .font(.largeTitle)
                    .foregroundStyle(Theme.Colors.primary)
                    .padding(.top, 48)
                    .accessibilityHidden(true)

                VStack(spacing: 8) {
                    Text(mismatch.title)
                        .font(.title2.bold())
                        .accessibilityAddTraits(.isHeader)
                    Text(mismatch.message(server: session.environment.displayName))
                        .font(.subheadline)
                        .foregroundStyle(Theme.Colors.secondaryLabel)
                }
                .multilineTextAlignment(.center)

                Button(action: checkAgain) {
                    Group {
                        if isChecking {
                            ProgressView().tint(.white)
                        } else {
                            Text("Check again").bold()
                        }
                    }
                    .frame(maxWidth: .infinity, minHeight: 28)
                }
                .buttonStyle(.borderedProminent)
                .tint(Theme.Colors.primarySurface)
                .controlSize(.large)
                .disabled(isChecking)

                Button("Change server") { isShowingServerPicker = true }
                    .tint(Theme.Colors.primary)

                if session.state != .signedOut {
                    Button("Sign out", role: .destructive) {
                        Task { await session.signOut() }
                    }
                }
            }
            .padding(Theme.Metrics.contentPadding)
            .frame(maxWidth: 420)
            .frame(maxWidth: .infinity)
        }
        .background(Theme.Colors.background)
        .sheet(isPresented: $isShowingServerPicker) {
            ServerPickerView(session: session)
        }
    }

    private func checkAgain() {
        Task {
            isChecking = true
            await session.checkServerVersion()
            isChecking = false
        }
    }
}

#Preview {
    VersionMismatchView(
        session: SessionStore(tokenStore: InMemoryDeviceTokenStore()),
        mismatch: .serverTooOld(version: 0)
    )
}
