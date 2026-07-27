//
//  SignInView.swift
//  TimeHex
//

import AuthenticationServices
import SwiftUI

/// Email/password and Sign in with Apple.
///
/// There is no signup path here on purpose: in-app signup needs the Turnstile
/// replacement that is scheduled for iOS M6, so early builds send people to the
/// web to create an account and say so plainly.
struct SignInView: View {
    let session: SessionStore

    @State private var email = ""
    @State private var password = ""
    /// Held across the Apple ceremony so the raw value can be posted afterwards.
    @State private var appleRawNonce = ""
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

                if let error = session.signInError {
                    Text(error)
                        .font(.footnote)
                        .foregroundStyle(Theme.Colors.danger)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .accessibilityAddTraits(.isStaticText)
                }

                signInButton
                divider
                appleButton
                signupFooter
            }
            .padding(Theme.Metrics.contentPadding)
            .frame(maxWidth: 420)
            .frame(maxWidth: .infinity)
        }
        .background(Theme.Colors.background)
        .scrollDismissesKeyboard(.interactively)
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
            Link("Create one at timehex.net", destination: session.client.environment.signupURL)
                .font(.footnote.weight(.semibold))
                .tint(Theme.Colors.primary)
            Text("Account creation isn't in the app yet.")
                .font(.caption)
                .foregroundStyle(Theme.Colors.tertiaryLabel)
        }
        .multilineTextAlignment(.center)
        .padding(.top, 8)
    }

    private func submit() {
        focusedField = nil
        Task { await session.signIn(email: email, password: password) }
    }

    private func handleAppleCompletion(_ result: Result<ASAuthorization, any Error>) {
        guard case let .success(authorization) = result else {
            // A user-cancelled ceremony is not an error worth surfacing.
            return
        }
        guard
            let credential = authorization.credential as? ASAuthorizationAppleIDCredential,
            let identityToken = AppleSignIn.identityToken(from: credential)
        else {
            return
        }

        let rawNonce = appleRawNonce
        let fullName = AppleSignIn.fullName(from: credential)

        Task {
            await session.signInWithApple(identityToken: identityToken, rawNonce: rawNonce, fullName: fullName)
        }
    }
}

#Preview {
    SignInView(session: SessionStore(tokenStore: InMemoryDeviceTokenStore()))
}
