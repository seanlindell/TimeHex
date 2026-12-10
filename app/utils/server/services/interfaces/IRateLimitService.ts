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
  | "dataImport";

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
}
