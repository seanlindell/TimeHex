/** The outcome of a password-reset action, with a developer-facing message. */
export type PasswordResetResult = {
  Success: boolean;
  Message: string;
};

export interface IPasswordResetService {
  sendPasswordResetEmail(email: string): Promise<boolean>;

  completePasswordReset(token: string, hashedPassword: string): Promise<PasswordResetResult>;
}
