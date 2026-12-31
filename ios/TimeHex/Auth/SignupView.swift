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
                    BrandLockup()
                        .padding(.top, 8)

                    signupCard

                    Text("If this server sends email, you'll receive a link that returns here to verify your address.")
                        .font(Theme.Typography.caption)
                        .foregroundStyle(Theme.Colors.muted)
                        .multilineTextAlignment(.center)

                    LegalLinksFooter()
                }
                .padding(Theme.Metrics.contentPadding)
                .frame(maxWidth: 420)
                .frame(maxWidth: .infinity)
            }
            .background(Theme.Colors.shell)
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

    private var signupCard: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("Create your account")
                .font(Theme.Typography.sectionTitle)
                .foregroundStyle(Theme.Colors.highlighted)
                .accessibilityAddTraits(.isHeader)

            fields

            if let error = session.signupError ?? session.signInError {
                Text(error)
                    .font(Theme.Typography.footnote)
                    .foregroundStyle(Theme.Colors.error)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .accessibilityAddTraits(.isStaticText)
            }

            Button(action: submit) {
                Group {
                    if session.isSigningUp {
                        ProgressView().tint(Theme.Colors.onPrimary)
                    } else {
                        Text("Create account")
                    }
                }
                .frame(maxWidth: .infinity)
            }
            .buttonStyle(.themed(isLarge: true))
            .disabled(isBusy || session.signupAvailability == .disabled)

            divider
            appleButton
        }
        .panel(padding: 20)
        .overlay(
            RoundedRectangle(cornerRadius: Theme.Metrics.cornerRadius)
                .strokeBorder(Theme.Colors.border, lineWidth: 1)
                .allowsHitTesting(false)
        )
    }

    private var fields: some View {
        VStack(alignment: .leading, spacing: 14) {
            labeledField("Name") {
                TextField("Name", text: $username, prompt: Text(verbatim: ""))
                    .textContentType(.name)
                    .focused($focusedField, equals: .username)
                    .submitLabel(.next)
                    .onSubmit { focusedField = .email }
            }

            labeledField("Email") {
                TextField("Email", text: $email, prompt: Text(verbatim: "you@example.com"))
                    .textContentType(.emailAddress)
                    .keyboardType(.emailAddress)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .focused($focusedField, equals: .email)
                    .submitLabel(.next)
                    .onSubmit { focusedField = .password }
            }

            labeledField("Password") {
                SecureField("Password", text: $password, prompt: Text(verbatim: ""))
                    .textContentType(.newPassword)
                    .focused($focusedField, equals: .password)
                    .submitLabel(.next)
                    .onSubmit { focusedField = .passwordConfirmation }
            }

            labeledField("Confirm password") {
                SecureField("Confirm password", text: $passwordConfirmation, prompt: Text(verbatim: ""))
                    .textContentType(.newPassword)
                    .focused($focusedField, equals: .passwordConfirmation)
                    .submitLabel(.go)
                    .onSubmit { submit() }
            }
        }
        .textFieldStyle(.themed)
    }

    private func labeledField(_ label: LocalizedStringKey, @ViewBuilder field: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(label)
                .font(Theme.Typography.footnoteStrong)
                .foregroundStyle(Theme.Colors.text)
            field()
        }
    }

    private var isBusy: Bool {
        session.isSigningUp || session.isSigningIn
    }

    private var divider: some View {
        HStack {
            Rectangle().fill(Theme.Colors.border).frame(height: 1)
            Text("or").font(Theme.Typography.footnote).foregroundStyle(Theme.Colors.muted)
            Rectangle().fill(Theme.Colors.border).frame(height: 1)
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
        .frame(height: 50)
        .clipShape(.rect(cornerRadius: Theme.Metrics.controlRadius))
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
        guard let appleID = authorization.credential as? ASAuthorizationAppleIDCredential,
              let credential = AppleSignIn.credential(from: appleID, rawNonce: appleRawNonce)
        else {
            session.reportAppleSignInFailure(nil, isSignup: true)
            return
        }

        Task {
            await session.signUpWithApple(credential)
        }
    }
}

#Preview {
    SignupView(session: SessionStore(tokenStore: InMemoryDeviceTokenStore()))
}
