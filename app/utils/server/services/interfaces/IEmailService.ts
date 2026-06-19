/** The outcome of an email-token action, with a developer-facing message. */
export type EmailResult = {
  Success: boolean;
  Message: string;
};

export interface IEmailService {
  sendVerificationEmail(userId: number, email: string): Promise<boolean>;

  completeVerification(token: string | null): Promise<EmailResult>;
}
