import type { User } from "~~/shared/types/service/User";
import type { LoginMethodsView } from "~~/shared/types/view/LoginMethodsView";
import type { AppleIdentity } from "./IAppleAuthService";

/** The values needed to register a new user (password should already be hashed, or null). */
export type RegisterUserInput = {
  username: string;
  email: string;
  password?: string | null;
  googleId?: string | null;
  appleId?: string | null;
  emailVerified: boolean;
  timezone: string;
};

export type GoogleIdentity = {
  GoogleUserId: string;
  Email: string;
  EmailVerified: boolean;
  Username: string;
};

export type ProviderLinkOutcome = "linked" | "conflict";

export type GoogleLoginOutcome =
  | { Status: "ok"; UserId: number; Username: string; Email: string; EmailVerified: boolean }
  | { Status: "signups_disabled" }
  | { Status: "identity_conflict" };

/** The outcome of resolving a verified Apple identity to a local account. */
export type AppleLoginOutcome =
  | { Status: "ok"; UserId: number; Username: string; Email: string; EmailVerified: boolean }
  | { Status: "signups_disabled" }
  | { Status: "email_missing" }
  | { Status: "identity_conflict" };

export interface IUserService {
  getUserByEmail(email: string): Promise<User | null>;

  getUserById(userId: number): Promise<User | null>;

  /**
   * The epoch-ms instant this account is suspended until, or null when it is
   * not suspended (including when a past suspension has already lapsed).
   */
  getActiveSuspension(userId: number): Promise<number | null>;


  getLoginMethods(userId: number): Promise<LoginMethodsView>;

  createUser(input: RegisterUserInput): Promise<number>;

  /**
   * Link a Google identity without taking it from another account or claiming
   * an identity whose verified email belongs to another account.
   */
  tryLinkGoogleAccount(
    userId: number,
    identity: Pick<GoogleIdentity, "GoogleUserId" | "Email" | "EmailVerified">,
  ): Promise<ProviderLinkOutcome>;

  unlinkGoogleAccount(userId: number): Promise<boolean>;

  unlinkAppleAccount(userId: number): Promise<boolean>;

  /**
   * Link an Apple identity with the same provider-id and verified-email
   * ownership rules as Google. Linking is a no-op when already linked here.
   */
  tryLinkAppleAccount(userId: number, identity: AppleIdentity): Promise<ProviderLinkOutcome>;

  /** Resolve a verified Google identity to a login or newly-created account. */
  findOrCreateGoogleUser(
    identity: GoogleIdentity,
    timezone: string,
    allowSignup: boolean,
  ): Promise<GoogleLoginOutcome>;

  /**
   * Resolve a verified Apple identity to an account: match by Apple user id,
   * fall back to the Apple-verified email (persisting the Apple id so future
   * relay-address logins keep working), and otherwise sign up when allowed.
   * `fullName` is only sent by Apple on the very first authorization.
   */
  findOrCreateAppleUser(
    identity: AppleIdentity,
    fullName: string | undefined,
    timezone: string,
    allowSignup: boolean,
  ): Promise<AppleLoginOutcome>;

  /** Permanently deletes the user and every row they own, in one transaction. */
  deleteAccount(userId: number): Promise<boolean>;

  /**
   * Deletes accounts that were sent a verification email more than `windowMs`
   * ago (default `UNVERIFIED_ACCOUNT_LIFETIME_MS`) and still have not used it,
   * each in its own transaction and each as completely as `deleteAccount`
   * would. An account with no verification email outstanding — never sent one,
   * or since changed its address — is not eligible at any age.
   * Accounts that are verified or that have a Google or Apple identity are
   * never touched — an Apple private-relay signup may legitimately never
   * verify. At most `PURGE_BATCH_LIMIT` accounts per call; returns how many
   * were deleted.
   */
  purgeStaleUnverifiedAccounts(windowMs?: number): Promise<number>;
}
