/** The outcome of a password-reset action, with a developer-facing message. */
export type PasswordResetResult = {
  Success: boolean;
  Message: string;
};

export interface IPasswordResetService {
  sendPasswordResetEmail(email: string): Promise<boolean>;

  /**
   * Sends a password reset email bound directly to an authenticated user ID,
   * so legacy case-colliding addresses cannot redirect an in-app reset to
   * another account.
   */
  sendPasswordResetEmailForUser(userId: number): Promise<boolean>;

  completePasswordReset(token: string, hashedPassword: string): Promise<PasswordResetResult>;
}
