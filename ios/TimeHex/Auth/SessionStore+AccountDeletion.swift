//
//  SessionStore+AccountDeletion.swift
//  TimeHex
//

import Foundation

extension SessionStore {
    /// Deletes the account on the server, then drops this device's token, which
    /// died with it.
    ///
    /// Returns why the account was not deleted, in words for the user, or nil
    /// when there is nothing to say: it is gone, or the session has ended. What
    /// a finished deletion leaves for the user to do in their Apple Account goes
    /// to the sign-in screen, which is where they end up.
    func deleteAccount(confirmedBy proof: AccountDeletionProof) async -> String? {
        let (client, token) = (client, tokenStore.token(for: environment))
        let notice: String?
        do {
            let result = try await client.deleteAccount(proof)
            guard result.success else {
                return result.responseObject ?? "Couldn't delete your account. Please try again."
            }
            notice = result.responseObject
        } catch APIError.unauthorized {
            // The client has already ended the session. A second try after a
            // lost response lands here: the first one did delete the account.
            return nil
        } catch {
            return (error as? APIError)?.userMessage ?? "Couldn't delete your account. Please try again."
        }

        // As in `signOut`: a sign-in that took over meanwhile is not this account's.
        guard client === self.client, tokenStore.load()?.key == token?.key else { return nil }
        await discardCredentials(notice: notice)
        return nil
    }
}
