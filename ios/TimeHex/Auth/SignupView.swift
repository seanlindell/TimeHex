//
//  SignupView.swift
//  TimeHex
//

import AuthenticationServices
import SwiftUI

/// Native account creation. The server remains authoritative for
/// `SIGNUPS_ENABLED`; local validation exists to make routine mistakes useful
/// before a rate-limited request is spent.
struct SignupView: View {
    let session: SessionStore

    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var colorScheme
    @State private var username = ""
    @State private var email = ""
    @State private var password = ""
    @State private var passwordConfirmation = ""
    @State private var appleRawNonce = ""
    @FocusState private var focusedField: Field?

    private enum Field {
        case username
        case email
        case password
        case passwordConfirmation
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 20) {
                    VStack(spacing: 8) {
                        Text("Create your account")
                            .font(.title2.bold())
                        Text("Start tracking without leaving the app.")
                            .font(.subheadline)
                            .foregroundStyle(Theme.Colors.secondaryLabel)
                    }

                    VStack(spacing: 12) {
                        TextField("Name", text: $username)
                            .textContentType(.name)
                            .focused($focusedField, equals: .username)
                            .submitLabel(.next)
                            .onSubmit { focusedField = .email }

                        TextField("Email", text: $email)
                            .textContentType(.emailAddress)
                            .keyboardType(.emailAddress)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .focused($focusedField, equals: .email)
                            .submitLabel(.next)
                            .onSubmit { focusedField = .password }

                        SecureField("Password", text: $password)
                            .textContentType(.newPassword)
                            .focused($focusedField, equals: .password)
                            .submitLabel(.next)
                            .onSubmit { focusedField = .passwordConfirmation }

                        SecureField("Confirm password", text: $passwordConfirmation)
                            .textContentType(.newPassword)
                            .focused($focusedField, equals: .passwordConfirmation)
                            .submitLabel(.go)
                            .onSubmit { submit() }
                    }
                    .textFieldStyle(.roundedBorder)

                    if let error = session.signupError ?? session.signInError {
                        Text(error)
                            .font(.footnote)
                            .foregroundStyle(Theme.Colors.danger)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .accessibilityAddTraits(.isStaticText)
                    }

                    Button(action: submit) {
                        Group {
                            if session.isSigningUp {
                                ProgressView().tint(.white)
                            } else {
                                Text("Create account").bold()
                            }
                        }
                        .frame(maxWidth: .infinity, minHeight: 28)
                    }
                    .buttonStyle(.borderedProminent)
                    .tint(Theme.Colors.primarySurface)
                    .controlSize(.large)
                    .disabled(isBusy || session.signupAvailability == .disabled)

                    divider
                    appleButton

                    Text("By creating an account, you'll receive an email with a link that returns here to verify your address.")
                        .font(.caption)
                        .foregroundStyle(Theme.Colors.tertiaryLabel)
                        .multilineTextAlignment(.center)
                }
                .padding(Theme.Metrics.contentPadding)
                .frame(maxWidth: 420)
                .frame(maxWidth: .infinity)
            }
            .background(Theme.Colors.background)
            .scrollDismissesKeyboard(.interactively)
            .navigationTitle("Sign up")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                        .disabled(isBusy)
                }
            }
        }
    }

    private var isBusy: Bool {
        session.isSigningUp || session.isSigningIn
    }

    private var divider: some View {
        HStack {
            Rectangle().fill(Theme.Colors.separator).frame(height: 1)
            Text("or").font(.footnote).foregroundStyle(Theme.Colors.tertiaryLabel)
            Rectangle().fill(Theme.Colors.separator).frame(height: 1)
        }
    }

    private var appleButton: some View {
        SignInWithAppleButton(.signUp) { request in
            let raw = AppleSignIn.makeRawNonce()
            appleRawNonce = raw
            request.requestedScopes = [.fullName, .email]
            request.nonce = AppleSignIn.sha256Hex(raw)
        } onCompletion: { result in
            handleAppleCompletion(result)
        }
        .signInWithAppleButtonStyle(colorScheme == .dark ? .white : .black)
        .id(colorScheme)
        .frame(height: 48)
        .disabled(isBusy || session.signupAvailability == .disabled)
    }

    private func submit() {
        focusedField = nil
        Task {
            await session.signUp(
                username: username,
                email: email,
                password: password,
                passwordConfirmation: passwordConfirmation
            )
        }
    }

    private func handleAppleCompletion(_ result: Result<ASAuthorization, any Error>) {
        let authorization: ASAuthorization
        switch result {
        case let .success(value):
            authorization = value
        case let .failure(error):
            // Silent only when the user cancelled.
            session.reportAppleSignInFailure(error, isSignup: true)
            return
        }
        guard let credential = authorization.credential as? ASAuthorizationAppleIDCredential,
              let identityToken = AppleSignIn.identityToken(from: credential)
        else {
            session.reportAppleSignInFailure(nil, isSignup: true)
            return
        }

        let rawNonce = appleRawNonce
        let fullName = AppleSignIn.fullName(from: credential)
        Task {
            await session.signUpWithApple(identityToken: identityToken, rawNonce: rawNonce, fullName: fullName)
        }
    }
}

#Preview {
    SignupView(session: SessionStore(tokenStore: InMemoryDeviceTokenStore()))
}
