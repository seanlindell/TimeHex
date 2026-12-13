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
                Image(systemName: "envelope.badge")
                    .font(.system(size: 48))
                    .foregroundStyle(Theme.Colors.primary)
                    .accessibilityHidden(true)

                VStack(spacing: 8) {
                    Text("Verify your email")
                        .font(.title2.bold())
                    Group {
                        switch context {
                        case .signup:
                            signupMessage
                        case .settings:
                            Text("Open the verification link sent to **\(email)**, or paste it below.")
                        }
                    }
                    .font(.subheadline)
                    .foregroundStyle(Theme.Colors.secondaryLabel)
                    .multilineTextAlignment(.center)
                }

                if let notice = session.verificationNotice {
                    Label(notice, systemImage: "checkmark.circle.fill")
                        .font(.footnote)
                        .foregroundStyle(Theme.Colors.primary)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }

                if let error = session.verificationError {
                    Text(error)
                        .font(.footnote)
                        .foregroundStyle(Theme.Colors.danger)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .accessibilityAddTraits(.isStaticText)
                }

                VStack(alignment: .leading, spacing: 8) {
                    Text("Or paste the link from your email")
                        .font(.footnote.weight(.semibold))
                    TextField("Verification link or token", text: $verificationInput)
                        .textContentType(.URL)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .focused($isInputFocused)
                        .submitLabel(.go)
                        .onSubmit { verify() }
                        .textFieldStyle(.roundedBorder)
                }

                Button(action: verify) {
                    Group {
                        if session.isVerifyingEmail {
                            ProgressView().tint(.white)
                        } else {
                            Text("Verify email").bold()
                        }
                    }
                    .frame(maxWidth: .infinity, minHeight: 28)
                }
                .buttonStyle(.borderedProminent)
                .tint(Theme.Colors.primarySurface)
                .controlSize(.large)
                .disabled(session.isVerifyingEmail || session.isResendingVerification)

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
                    .font(.footnote.weight(.semibold))
                    .disabled(session.isVerifyingEmail || session.isResendingVerification)

                    Button("Sign out", role: .destructive) {
                        Task { await session.signOut() }
                    }
                    .font(.footnote)
                    .disabled(session.isVerifyingEmail || session.isResendingVerification)
                }

                Text(verificationFootnote)
                    .font(.caption)
                    .foregroundStyle(Theme.Colors.tertiaryLabel)
                    .multilineTextAlignment(.center)
            }
            .padding(Theme.Metrics.contentPadding)
            .padding(.top, 48)
            .frame(maxWidth: 420)
            .frame(maxWidth: .infinity)
        }
        .background(Theme.Colors.background)
        .scrollDismissesKeyboard(.interactively)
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
