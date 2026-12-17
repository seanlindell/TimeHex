import type { PendingEmailChange } from "./ISettingsService";

/** The outcome of an email-token action, with a developer-facing message. */
export type EmailResult = {
  Success: boolean;
  Message: string;
};

export interface IEmailService {
  sendVerificationEmail(userId: number, email: string): Promise<boolean>;

  completeVerification(token: string | null): Promise<EmailResult>;

  /**
   * Mail the confirmation link of a pending email change (#319) to the new
   * address and, once that is accepted, activate the request and send the
   * old address a notice with a cancel link (best effort). True when the
   * confirmation went out and the request is live; false when it could not
   * be sent (the request is then removed) or was replaced meanwhile.
   */
  sendEmailChangeConfirmation(change: PendingEmailChange): Promise<boolean>;

  /** Remove a pending email change whose confirmation will not be sent. Never throws. */
  discardEmailChange(token: string): Promise<void>;

  /**
   * Follow a confirmation link: move the account to the pending address,
   * marked verified, and end every link the old address was sent.
   */
  confirmEmailChange(token: string | null): Promise<EmailResult>;

  /**
   * Follow the cancel link the old address was sent: withdraw the pending
   * change and end every session signed in to the account.
   */
  cancelEmailChangeByLink(cancelToken: string | null): Promise<EmailResult>;

  /** Emails the user a one-hour confirmation code for deleting their account. */
  sendAccountDeletionEmail(userId: number): Promise<boolean>;

  /** Checks that `token` is a live account-deletion code belonging to `userId`. */
  verifyAccountDeletionToken(userId: number, token: string | null): Promise<EmailResult>;
}
