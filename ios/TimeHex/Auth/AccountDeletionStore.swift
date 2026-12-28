//
//  AccountDeletionStore.swift
//  TimeHex
//

import Foundation
import Observation

/// What the delete-account screen asks for, and how far it has got.
///
/// The server wants fresh proof before it deletes anything: the password, or
/// for an account without one a code it emails.
@MainActor
@Observable
final class AccountDeletionStore {
    enum Confirmation: Equatable {
        case loading
        case password
        case emailedCode
        /// No password, and the server can't send the code either.
        case unavailable
        case failed(String)
    }

    private(set) var confirmation: Confirmation = .loading
    private(set) var isSendingCode = false
    private(set) var hasSentCode = false
    private(set) var isDeleting = false
    private(set) var error: String?

    private let session: SessionStore

    init(session: SessionStore) {
        self.session = session
    }

    func load() async {
        confirmation = .loading
        let client = session.client
        do {
            if try await client.loginMethods().password {
                confirmation = .password
            } else {
                confirmation = try await client.authProviders().email ? .emailedCode : .unavailable
            }
        } catch {
            // Cancelled means the screen went away; it asks again when it returns.
            guard !(error is CancellationError) else { return }
            confirmation = .failed((error as? APIError)?.userMessage ?? "Couldn't load your account. Please try again.")
        }
    }

    func sendCode() async {
        guard !isSendingCode else { return }
        isSendingCode = true
        error = nil
        defer { isSendingCode = false }

        do {
            let result = try await session.client.startAccountDeletion()
            if result.success {
                hasSentCode = true
            } else {
                error = result.responseObject ?? "Couldn't send the code. Please try again."
            }
        } catch {
            guard !(error is CancellationError) else { return }
            self.error = (error as? APIError)?.userMessage ?? "Couldn't send the code. Please try again."
        }
    }

    /// - Parameter input: the password or the emailed code, whichever
    ///   `confirmation` asks for.
    func delete(confirmedBy input: String) async {
        guard !isDeleting, let proof = proof(from: input) else { return }
        isDeleting = true
        error = nil
        defer { isDeleting = false }
        error = await session.deleteAccount(confirmedBy: proof)
    }

    /// Nil while there is nothing to send.
    func proof(from input: String) -> AccountDeletionProof? {
        switch confirmation {
        case .password:
            // As typed: a password may start or end with a space.
            return input.isEmpty ? nil : .password(input)
        case .emailedCode:
            // Copying out of an email often takes a space or newline along.
            let code = input.trimmingCharacters(in: .whitespacesAndNewlines)
            return code.isEmpty ? nil : .emailedCode(code)
        case .loading, .unavailable, .failed:
            return nil
        }
    }
}
