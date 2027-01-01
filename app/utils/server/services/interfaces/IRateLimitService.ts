/** The named, pre-configured rate limits the app enforces. */
export type RateLimitAction =
  | "forgotPasswordIp"
  | "forgotPasswordEmailIp"
  | "forgotPasswordEmail"
  | "verificationEmail"
  | "passwordResetEmail"
  | "accountDeletionEmail"
  | "deviceTokenIp"
  | "deviceTokenEmailIp"
  | "deviceTokenEmail"
  | "appleAuthIp"
  | "signupIp"
  | "loginIp"
  | "loginEmailIp"
  | "loginEmail"
  | "completeResetPasswordIp"
  | "completeVerificationIp"
  | "dataExport"
  | "emailChangePassword"
  | "accountDeletionProof"
  | "passwordChange"
  | "dataImport"
  | "billingSession"
  | "clientAuthorize"
  | "clientTokenIp"
  | "oauthRegisterIp"
  | "oauthTokenIp";

/** The outcome of attempting to consume a point against a rate limit. */
export type RateLimitOutcome = {
  /** Whether the action is allowed (a point was consumed) or has been throttled. */
  Allowed: boolean;
  /** Seconds until the caller may retry. 0 when allowed. */
  RetryAfterSeconds: number;
};

export interface IRateLimitService {
  /**
   * Consume a single point from `action`'s limiter for `key` (an IP, email,
   * or user id). Returns whether the action is allowed. Fails open unless the
   * limit says otherwise: if the underlying store errors, the action is
   * allowed so a limiter outage never blocks legitimate auth emails. The
   * password sign-in limits fail closed.
   *
   * Rejections are appended to the violation log. Pass `sourceIp` for limits
   * that are keyed by something other than the address — it is the only way
   * the log can tie an email- or user-keyed limit back to where it came from.
   * The `*EmailIp` limits count the email per `sourceIp`, so pass it there.
   */
  consume(action: RateLimitAction, key: string, sourceIp?: string): Promise<RateLimitOutcome>;

  /**
   * Remove the violation log's rows that name this account: those keyed on
   * its user id and those keyed on its email address. IP-keyed rows stay,
   * because they name an address rather than an account. Runs on whatever
   * `getDb()` holds, so account deletion calls it inside its transaction and
   * the log forgets the account exactly when the account goes.
   */
  deleteAccountViolations(userId: number, email: string): Promise<void>;

  /**
   * Drop the limiters' counters keyed on this account's user id and email
   * address. Best effort and never throws: it runs after the account is
   * gone, and a counter left behind holds only a number and an expiry, so a
   * failure is logged rather than surfaced. The `*EmailIp` counters are
   * left to expire, since their stored key includes a source address.
   */
  clearAccountLimits(userId: number, email: string): Promise<void>;
}
