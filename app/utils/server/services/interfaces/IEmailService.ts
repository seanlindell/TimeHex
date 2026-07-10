/** The outcome of an email-token action, with a developer-facing message. */
export type EmailResult = {
  Success: boolean;
  Message: string;
};

export interface IEmailService {
  sendVerificationEmail(userId: number, email: string): Promise<boolean>;

  completeVerification(token: string | null): Promise<EmailResult>;

  /** Emails the user a one-hour confirmation code for deleting their account. */
  sendAccountDeletionEmail(userId: number): Promise<boolean>;

  /** Checks that `token` is a live account-deletion code belonging to `userId`. */
  verifyAccountDeletionToken(userId: number, token: string | null): Promise<EmailResult>;
}
