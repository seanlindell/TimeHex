import type { Settings } from "~~/shared/types/service/Settings";
import type { SettingsView } from "~~/shared/types/view/SettingsView";
import type { UserTimezoneView } from "~~/shared/types/view/UserTimezoneView";

/** The values a user can change on the settings page. */
export type UpdateSettingsInput = {
  /** A partial save leaves omitted fields unchanged. */
  partial?: boolean;
  username?: string;
  email?: string;
  timeZoneId?: number | string;
  entryFillType?: Settings["EntryFillType"];
  percentageCalculationType?: Settings["GoalPercentageCalculationType"];
  /** Omitted leaves the stored style unchanged; anything not in the list is rejected. */
  dayCompletionStyle?: unknown;
  /** 0 disables reminders; otherwise 1–24 whole hours. Omitted keeps the stored value. */
  forgottenTimerHours?: unknown;
  /** Omitted leaves the stored format unchanged; anything not in the list is rejected. */
  clockFormat?: unknown;
};

/** The identity of the user whose settings are being updated. */
export type SettingsUser = {
  id: number;
  username: string;
  email: string;
  emailVerified: boolean;
};

/**
 * What the request proved about who is making it, for the one change that
 * needs more than being signed in: the email address, which is where password
 * resets and the account-deletion code are sent.
 */
export type SettingsCredentials = {
  /**
   * The stored password hash the request's `currentPassword` was checked
   * against and matched, or null when no password was given or it did not
   * match. The hash, not a yes/no: the save goes through only while the
   * account still has this password, so a reset in between refuses it.
   */
  VerifiedPasswordHash: string | null;
  /**
   * True when the request supplied a non-empty `currentPassword` (even if it
   * did not verify), so the service can report an incorrect password instead
   * of asking the user to enter one (ACC-8, USE-15).
   */
  PasswordProvided?: boolean;
  /**
   * Epoch ms the browser session signed in, or null when the request was
   * authorized by an API key (or the session does not say).
   */
  BrowserSignedInAt: number | null;
};

/** How this instance handles an email change. */
export type SettingsUpdateOptions = {
  /**
   * True to hold an email change until the new address confirms it (#319),
   * which needs an email provider to mail the link; false to apply it at
   * once, on an instance that has none.
   */
  HoldEmailChange: boolean;
};

/**
 * An email change the save recorded as pending (#319): the request row is
 * stored inactive, and the endpoint mails `Token` to `NewEmail` and
 * `CancelToken` to `OldEmail`, then activates it. The tokens never leave the
 * server except in those two emails.
 */
export type PendingEmailChange = {
  OldEmail: string;
  NewEmail: string;
  Token: string;
  CancelToken: string;
  /** Epoch seconds the confirmation link stops working. */
  ExpiresAt: number;
};

/** Result of a settings update, including the value the endpoint needs to refresh the session. */
export type SettingsUpdateResult = {
  Success: boolean;
  Message: string;
  MarkEmailVerified: boolean;
  /** The username and email as stored after a successful save, for the session; null otherwise. */
  Username?: string | null;
  Email?: string | null;
  /**
   * True when this save moved the account to a different address, which is
   * then unverified. Only on an instance without email delivery; elsewhere a
   * change is held (`PendingEmailChange`) and the address stays as it was.
   */
  EmailChanged?: boolean;
  /** Set when this save asked for an email change that waits for confirmation. */
  PendingEmailChange?: PendingEmailChange;
};

/** Result of updating only the user's timezone (e.g. to match their browser). */
export type TimezoneUpdateResult = {
  Success: boolean;
  Message: string;
};

export interface ISettingsService {
  getUserSettings(userId: number): Promise<SettingsView | null>;

  /**
   * Save the settings page. Changing the email additionally needs the
   * current password when the account has one, or, for an account that signs
   * in only with Google or Apple, a browser session that signed in within
   * `RECENT_SIGN_IN_MS`. Every other field needs only an authorized request.
   * An email change is held until the new address confirms it unless
   * `options.HoldEmailChange` is false (no email provider).
   */
  updateUserSettings(
    currentUser: SettingsUser,
    input: UpdateSettingsInput,
    credentials: SettingsCredentials,
    options?: SettingsUpdateOptions,
  ): Promise<SettingsUpdateResult>;

  /**
   * Withdraw the account's pending email change, if any (#319): the owner's
   * own cancel from the settings page. True when there was one.
   */
  cancelEmailChange(userId: number): Promise<boolean>;

  /**
   * Whether saving `email` would change the account's stored address, the one
   * change that needs a password. Lets the endpoint skip the rate-limited
   * password check on every other save.
   */
  isEmailChange(userId: number, email: unknown): Promise<boolean>;

  getUserTimezone(userId: number): Promise<UserTimezoneView | null>;

  updateTimezoneByName(userId: number, username: string, timezoneName: string): Promise<TimezoneUpdateResult>;
}
