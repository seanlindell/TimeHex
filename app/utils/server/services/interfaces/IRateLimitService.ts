/** The named, pre-configured rate limits the app enforces. */
export type RateLimitAction =
  | "forgotPasswordIp"
  | "forgotPasswordEmail"
  | "verificationEmail"
  | "passwordResetEmail"
  | "accountDeletionEmail"
  | "deviceTokenIp"
  | "deviceTokenEmail"
  | "appleAuthIp"
  | "signupIp"
  | "loginIp"
  | "loginEmail"
  | "completeResetPasswordIp"
  | "dataExport";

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
   * or user id). Returns whether the action is allowed. Fails open: if the
   * underlying store errors, the action is allowed so a limiter outage never
   * blocks legitimate auth emails.
   */
  consume(action: RateLimitAction, key: string): Promise<RateLimitOutcome>;
}
