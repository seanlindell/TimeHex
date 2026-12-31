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
                BrandLockup()
                    .padding(.top, 36)

                VStack(spacing: 16) {
                    Image(systemName: "arrow.down.circle")
                        .font(.system(size: 36))
                        .foregroundStyle(Theme.Colors.primary)
                        .accessibilityHidden(true)

                    VStack(spacing: 8) {
                        Text(mismatch.title)
                            .font(Theme.Typography.sectionTitle)
                            .foregroundStyle(Theme.Colors.highlighted)
                            .accessibilityAddTraits(.isHeader)
                        Text(mismatch.message(server: session.environment.displayName))
                            .font(Theme.Typography.subheadline)
                            .foregroundStyle(Theme.Colors.muted)
                    }
                    .multilineTextAlignment(.center)

                    Button(action: checkAgain) {
                        Group {
                            if isChecking {
                                ProgressView().tint(Theme.Colors.onPrimary)
                            } else {
                                Text("Check again")
                            }
                        }
                        .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.themed(isLarge: true))
                    .disabled(isChecking)
                }
                .panel(padding: 20)
                .overlay(
                    RoundedRectangle(cornerRadius: Theme.Metrics.cornerRadius)
                        .strokeBorder(Theme.Colors.border, lineWidth: 1)
                        .allowsHitTesting(false)
                )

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
        .background(Theme.Colors.shell)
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
