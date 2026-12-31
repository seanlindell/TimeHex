//
//  EmailVerificationView.swift
//  TimeHex
//

import SwiftUI

/// Keeps the email-verification journey in the app. Production email links are
/// universal links; the paste field is also useful on Simulator/local servers
/// where Associated Domains cannot claim a localhost URL.
struct EmailVerificationView: View {
    enum PresentationContext {
        case signup
        case settings
    }

    let session: SessionStore
    let email: String
    var context: PresentationContext = .signup

    @State private var verificationInput = ""
    @FocusState private var isInputFocused: Bool

    var body: some View {
        ScrollView {
            VStack(spacing: 20) {
                if context == .signup {
                    BrandLockup()
                        .padding(.top, 24)
                }

                verificationCard
                secondaryActions

                Text(verificationFootnote)
                    .font(Theme.Typography.caption)
                    .foregroundStyle(Theme.Colors.muted)
                    .multilineTextAlignment(.center)
            }
            .padding(Theme.Metrics.contentPadding)
            .padding(.top, context == .signup ? 12 : 8)
            .frame(maxWidth: 420)
            .frame(maxWidth: .infinity)
        }
        .background(Theme.Colors.shell)
        .scrollDismissesKeyboard(.interactively)
    }

    private var verificationCard: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(spacing: 12) {
                Image(systemName: "envelope.badge")
                    .font(.system(size: 28))
                    .foregroundStyle(Theme.Colors.primary)
                    .accessibilityHidden(true)

                Text("Verify your email")
                    .font(Theme.Typography.sectionTitle)
                    .foregroundStyle(Theme.Colors.highlighted)
                    .accessibilityAddTraits(.isHeader)
            }

            Group {
                switch context {
                case .signup:
                    signupMessage
                case .settings:
                    Text("Open the verification link sent to **\(email)**, or paste it below.")
                }
            }
            .font(Theme.Typography.subheadline)
            .foregroundStyle(Theme.Colors.muted)

            if let notice = session.verificationNotice {
                Label(notice, systemImage: "checkmark.circle.fill")
                    .font(Theme.Typography.footnote)
                    .foregroundStyle(Theme.Colors.primary)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }

            if let error = session.verificationError {
                Text(error)
                    .font(Theme.Typography.footnote)
                    .foregroundStyle(Theme.Colors.error)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .accessibilityAddTraits(.isStaticText)
            }

            VStack(alignment: .leading, spacing: 6) {
                Text("Or paste the link from your email")
                    .font(Theme.Typography.footnoteStrong)
                    .foregroundStyle(Theme.Colors.text)
                TextField("Verification link or token", text: $verificationInput)
                    .textContentType(.URL)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .focused($isInputFocused)
                    .submitLabel(.go)
                    .onSubmit { verify() }
                    .textFieldStyle(.themed)
            }

            Button(action: verify) {
                Group {
                    if session.isVerifyingEmail {
                        ProgressView().tint(Theme.Colors.onPrimary)
                    } else {
                        Text("Verify email")
                    }
                }
                .frame(maxWidth: .infinity)
            }
            .buttonStyle(.themed(isLarge: true))
            .disabled(session.isVerifyingEmail || session.isResendingVerification)
        }
        .panel(padding: 20)
        .overlay(
            RoundedRectangle(cornerRadius: Theme.Metrics.cornerRadius)
                .strokeBorder(Theme.Colors.border, lineWidth: 1)
                .allowsHitTesting(false)
        )
    }

    private var secondaryActions: some View {
        VStack(spacing: 12) {
            Button {
                Task { await session.resendVerificationEmail() }
            } label: {
                if session.isResendingVerification {
                    ProgressView()
                } else {
                    Text("Send another email")
                }
            }
            .disabled(session.isVerifyingEmail || session.isResendingVerification)

            if context == .signup {
                Button("Continue for now") {
                    session.continueWithoutVerification()
                }
                .font(Theme.Typography.footnoteStrong)
                .disabled(session.isVerifyingEmail || session.isResendingVerification)

                Button("Sign out", role: .destructive) {
                    Task { await session.signOut() }
                }
                .font(Theme.Typography.footnote)
                .disabled(session.isVerifyingEmail || session.isResendingVerification)
            }
        }
    }

    /// Only claims a link was sent when the server said it can send email:
    /// signup succeeds either way, and a self-hosted server with no email
    /// provider sends nothing.
    @ViewBuilder private var signupMessage: some View {
        switch session.emailDelivery {
        case .available:
            Text("We sent a verification link to **\(email)**. Open it on this device to return to TimeHex.")
        case .unavailable:
            Text(
                """
                This server isn't set up to send email, so no verification link is coming to **\(email)**. \
                You can continue and use TimeHex.
                """
            )
        case .unknown:
            Text(
                """
                If this server sends email, a verification link is on its way to **\(email)**. \
                Open it on this device to return to TimeHex.
                """
            )
        }
    }

    private func verify() {
        isInputFocused = false
        Task { await session.completeEmailVerification(from: verificationInput) }
    }

    private var verificationFootnote: String {
        switch context {
        case .signup:
            "You can use TimeHex before verification, but verifying now keeps account recovery available."
        case .settings:
            "Verifying your email keeps account recovery available."
        }
    }
}

#Preview {
    EmailVerificationView(
        session: SessionStore(tokenStore: InMemoryDeviceTokenStore()),
        email: "person@example.com"
    )
}
