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
                header

                VStack(spacing: 12) {
                    emailField
                    passwordField
                }

                if let notice = session.verificationNotice {
                    Label(notice, systemImage: "checkmark.circle.fill")
                        .font(.footnote)
                        .foregroundStyle(Theme.Colors.primary)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .accessibilityAddTraits(.isStaticText)
                }

                // A verification link opened while signed out reports here: an
                // expired link, or one from a different server.
                if let error = session.verificationError {
                    Text(error)
                        .font(.footnote)
                        .foregroundStyle(Theme.Colors.danger)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .accessibilityAddTraits(.isStaticText)
                }

                if let error = session.signInError {
                    Text(error)
                        .font(.footnote)
                        .foregroundStyle(Theme.Colors.danger)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .accessibilityAddTraits(.isStaticText)
                }

                signInButton
                divider
                if googleServer == session.environment {
                    Button {
                        focusedField = nil
                        Task {
                            await session.browserSignIn { url in
                                try await browser.authenticate(using: url, callbackURLScheme: BrowserSignIn.scheme)
                            }
                        }
                    } label: {
                        Text("Continue with Google").bold().frame(maxWidth: .infinity, minHeight: 36)
                    }
                    .buttonStyle(.bordered)
                    .disabled(session.isSigningIn)
                }
                appleButton
                signupFooter
                serverFooter
                LegalLinksFooter()
            }
            .padding(Theme.Metrics.contentPadding)
            .frame(maxWidth: 420)
            .frame(maxWidth: .infinity)
        }
        .background(Theme.Colors.background)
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

    private var header: some View {
        VStack(spacing: 8) {
            Text("TimeHex")
                .font(.largeTitle.bold())
                .foregroundStyle(Theme.Colors.primary)
            Text("Sign in to track your time.")
                .font(.subheadline)
                .foregroundStyle(Theme.Colors.secondaryLabel)
        }
        .padding(.top, 48)
    }

    private var emailField: some View {
        TextField("Email", text: $email)
            .textContentType(.username)
            .keyboardType(.emailAddress)
            .textInputAutocapitalization(.never)
            .autocorrectionDisabled()
            .focused($focusedField, equals: .email)
            .submitLabel(.next)
            .onSubmit { focusedField = .password }
            .textFieldStyle(.roundedBorder)
    }

    private var passwordField: some View {
        SecureField("Password", text: $password)
            .textContentType(.password)
            .focused($focusedField, equals: .password)
            .submitLabel(.go)
            .onSubmit { submit() }
            .textFieldStyle(.roundedBorder)
    }

    private var signInButton: some View {
        Button(action: submit) {
            Group {
                if session.isSigningIn {
                    ProgressView().tint(.white)
                } else {
                    Text("Sign in").bold()
                }
            }
            .frame(maxWidth: .infinity, minHeight: 28)
        }
        .buttonStyle(.borderedProminent)
        .tint(Theme.Colors.primarySurface)
        .controlSize(.large)
        .disabled(session.isSigningIn)
    }

    private var divider: some View {
        HStack {
            Rectangle().fill(Theme.Colors.separator).frame(height: 1)
            Text("or").font(.footnote).foregroundStyle(Theme.Colors.tertiaryLabel)
            Rectangle().fill(Theme.Colors.separator).frame(height: 1)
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
        .frame(height: 48)
        .disabled(session.isSigningIn)
    }

    private var signupFooter: some View {
        VStack(spacing: 6) {
            Text("Don't have an account?")
                .font(.footnote)
                .foregroundStyle(Theme.Colors.secondaryLabel)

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
                .font(.footnote.weight(.semibold))
                .tint(Theme.Colors.primary)
            case .disabled:
                Text("New account signup is currently closed.")
                    .font(.caption)
                    .foregroundStyle(Theme.Colors.tertiaryLabel)
            }
        }
        .multilineTextAlignment(.center)
        .padding(.top, 8)
    }

    /// Which server these credentials will be sent to. Always visible, because
    /// on a self-hosted instance "wrong password" and "right password, wrong
    /// server" look identical from here.
    private var serverFooter: some View {
        Button {
            session.resetSignup()
            isShowingServerPicker = true
        } label: {
            Label("Server: \(session.environment.displayName)", systemImage: "server.rack")
                .font(.caption)
                .foregroundStyle(Theme.Colors.tertiaryLabel)
        }
        .buttonStyle(.plain)
        .padding(.top, 4)
        .accessibilityHint("Change which TimeHex server the app connects to")
        // Attached here rather than beside the signup sheet: SwiftUI honours
        // only the last `.sheet` applied to a given view, so two on the same
        // one would leave this button doing nothing.
        .sheet(isPresented: $isShowingServerPicker) {
            ServerPickerView(session: session)
        }
    }

    private func submit() {
        focusedField = nil
        Task { await session.signIn(email: email, password: password) }
    }

    private func handleAppleCompletion(_ result: Result<ASAuthorization, any Error>) {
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
