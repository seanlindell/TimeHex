//
//  SignInView.swift
//  TimeHex
//

import AuthenticationServices
import SwiftUI

/// Email/password and Sign in with Apple, with the native signup flow presented
/// from the footer when the server allows self-serve account creation.
struct SignInView: View {
    let session: SessionStore

    @Environment(\.webAuthenticationSession) private var browser
    @State private var googleServer: APIEnvironment?
    @State private var email = ""
    @State private var password = ""
    /// Held across the Apple ceremony so the raw value can be posted afterwards.
    @State private var appleRawNonce = ""
    @State private var isShowingSignup = false
    @State private var isShowingServerPicker = false
    @FocusState private var focusedField: Field?
    @Environment(\.colorScheme) private var colorScheme

    private enum Field {
        case email
        case password
    }

    var body: some View {
        ScrollView {
            VStack(spacing: 24) {
                BrandLockup()
                    .padding(.top, 36)

                signInCard
                signupFooter
                serverFooter
                LegalLinksFooter()
            }
            .padding(Theme.Metrics.contentPadding)
            .frame(maxWidth: 420)
            .frame(maxWidth: .infinity)
        }
        .background(Theme.Colors.shell)
        .scrollDismissesKeyboard(.interactively)
        .sheet(isPresented: $isShowingSignup) {
            SignupView(session: session)
        }
        .task(id: session.environment) {
            googleServer = nil
            let client = session.client
            if let providers = try? await client.authProviders(), providers.canSignInWithGoogle,
               !Task.isCancelled, session.client === client {
                googleServer = session.environment
            }
        }
        .task(id: session.environment) {
            // `.unavailable` means the last check never got an answer (offline
            // at launch, say), so it is asked again rather than kept for good.
            if session.signupAvailability == .checking || session.signupAvailability == .unavailable {
                await session.loadSignupAvailability()
            }
        }
    }

    private var signInCard: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("Sign in")
                .font(Theme.Typography.sectionTitle)
                .foregroundStyle(Theme.Colors.highlighted)
                .accessibilityAddTraits(.isHeader)

            VStack(alignment: .leading, spacing: 14) {
                emailField
                passwordField
            }

            statusMessages
            signInButton
            divider
            if googleServer == session.environment {
                googleButton
            }
            appleButton
        }
        .panel(padding: 20)
        .overlay(
            RoundedRectangle(cornerRadius: Theme.Metrics.cornerRadius)
                .strokeBorder(Theme.Colors.border, lineWidth: 1)
                .allowsHitTesting(false)
        )
    }

    @ViewBuilder
    private var statusMessages: some View {
        if let notice = session.verificationNotice {
            Label(notice, systemImage: "checkmark.circle.fill")
                .font(Theme.Typography.footnote)
                .foregroundStyle(Theme.Colors.primary)
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityAddTraits(.isStaticText)
        }

        // A verification link opened while signed out reports here: an
        // expired link, or one from a different server.
        if let error = session.verificationError {
            Text(error)
                .font(Theme.Typography.footnote)
                .foregroundStyle(Theme.Colors.error)
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityAddTraits(.isStaticText)
        }

        if let error = session.signInError {
            Text(error)
                .font(Theme.Typography.footnote)
                .foregroundStyle(Theme.Colors.error)
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityAddTraits(.isStaticText)
        }
    }

    private var emailField: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("Email")
                .font(Theme.Typography.footnoteStrong)
                .foregroundStyle(Theme.Colors.text)
            TextField("Email", text: $email, prompt: Text(verbatim: "you@example.com"))
                .textContentType(.username)
                .keyboardType(.emailAddress)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .focused($focusedField, equals: .email)
                .submitLabel(.next)
                .onSubmit { focusedField = .password }
                .textFieldStyle(.themed)
        }
    }

    private var passwordField: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("Password")
                .font(Theme.Typography.footnoteStrong)
                .foregroundStyle(Theme.Colors.text)
            SecureField("Password", text: $password, prompt: Text(verbatim: ""))
                .textContentType(.password)
                .focused($focusedField, equals: .password)
                .submitLabel(.go)
                .onSubmit { submit() }
                .textFieldStyle(.themed)
        }
    }

    private var signInButton: some View {
        Button(action: submit) {
            Group {
                if session.isSigningIn {
                    ProgressView().tint(Theme.Colors.onPrimary)
                } else {
                    Text("Sign in")
                }
            }
            .frame(maxWidth: .infinity)
        }
        .buttonStyle(.themed(isLarge: true))
        .disabled(session.isSigningIn)
    }

    private var googleButton: some View {
        Button {
            focusedField = nil
            Task {
                await session.browserSignIn { url in
                    try await browser.authenticate(using: url, callbackURLScheme: BrowserSignIn.scheme)
                }
            }
        } label: {
            Text("Continue with Google").frame(maxWidth: .infinity)
        }
        .buttonStyle(.themed(.quiet, isLarge: true))
        .disabled(session.isSigningIn)
    }

    private var divider: some View {
        HStack {
            Rectangle().fill(Theme.Colors.border).frame(height: 1)
            Text("or").font(Theme.Typography.footnote).foregroundStyle(Theme.Colors.muted)
            Rectangle().fill(Theme.Colors.border).frame(height: 1)
        }
    }

    private var appleButton: some View {
        SignInWithAppleButton(.signIn) { request in
            // Apple receives the hash; `auth/apple` receives the raw value and
            // hashes it again to compare against the token's nonce claim.
            let raw = AppleSignIn.makeRawNonce()
            appleRawNonce = raw
            request.requestedScopes = [.fullName, .email]
            request.nonce = AppleSignIn.sha256Hex(raw)
        } onCompletion: { result in
            handleAppleCompletion(result)
        }
        // Must invert with the background: a `.black` button on the dark-mode
        // background is black-on-black and effectively invisible.
        .signInWithAppleButtonStyle(colorScheme == .dark ? .white : .black)
        // The style is baked into the underlying ASAuthorizationAppleIDButton
        // when it is created and is *not* re-applied on a trait change, so
        // toggling appearance while this screen is open would otherwise leave
        // the old style in place — an invisible button. Keying on the scheme
        // forces SwiftUI to rebuild it.
        .id(colorScheme)
        .frame(height: 50)
        .clipShape(.rect(cornerRadius: Theme.Metrics.controlRadius))
        .disabled(session.isSigningIn)
    }
}

private extension SignInView {
    var signupFooter: some View {
        VStack(spacing: 6) {
            Text("Don't have an account?")
                .font(Theme.Typography.footnote)
                .foregroundStyle(Theme.Colors.muted)

            switch session.signupAvailability {
            case .checking:
                ProgressView()
                    .controlSize(.small)
                    .accessibilityLabel("Checking signup availability")
            case .enabled, .unavailable:
                Button("Create an account") {
                    session.resetSignup()
                    isShowingSignup = true
                }
                .font(Theme.Typography.footnoteStrong)
                .tint(Theme.Colors.primary)
            case .disabled:
                Text("New account signup is currently closed.")
                    .font(Theme.Typography.caption)
                    .foregroundStyle(Theme.Colors.muted)
            }
        }
        .multilineTextAlignment(.center)
    }

    /// Which server these credentials will be sent to. Always visible, because
    /// on a self-hosted instance "wrong password" and "right password, wrong
    /// server" look identical from here.
    var serverFooter: some View {
        Button {
            session.resetSignup()
            isShowingServerPicker = true
        } label: {
            Label("Server: \(session.environment.displayName)", systemImage: "server.rack")
                .font(Theme.Typography.caption)
                .foregroundStyle(Theme.Colors.muted)
        }
        .buttonStyle(.plain)
        .accessibilityHint("Change which TimeHex server the app connects to")
        // Attached here rather than beside the signup sheet: SwiftUI honours
        // only the last `.sheet` applied to a given view, so two on the same
        // one would leave this button doing nothing.
        .sheet(isPresented: $isShowingServerPicker) {
            ServerPickerView(session: session)
        }
    }

    func submit() {
        focusedField = nil
        Task { await session.signIn(email: email, password: password) }
    }

    func handleAppleCompletion(_ result: Result<ASAuthorization, any Error>) {
        let authorization: ASAuthorization
        switch result {
        case let .success(value):
            authorization = value
        case let .failure(error):
            // Silent only when the user cancelled.
            session.reportAppleSignInFailure(error, isSignup: false)
            return
        }
        guard
            let appleID = authorization.credential as? ASAuthorizationAppleIDCredential,
            let credential = AppleSignIn.credential(from: appleID, rawNonce: appleRawNonce)
        else {
            session.reportAppleSignInFailure(nil, isSignup: false)
            return
        }

        Task {
            await session.signInWithApple(credential)
        }
    }
}

#Preview {
    SignInView(session: SessionStore(tokenStore: InMemoryDeviceTokenStore()))
}
