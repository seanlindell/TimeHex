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

/** Thrown by `createUser` when the instance is not accepting a new account. */
export class SignupsClosedError extends Error {
  constructor() {
    super("Not accepting signups right now.");
    this.name = "SignupsClosedError";
  }
}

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

  /**
   * Create the account, its settings and its default dashboard.
   *
   * `signupsEnabledByConfig` is the SIGNUPS_ENABLED switch. When it is off
   * the account is created only if the instance has none yet — the check runs
   * inside the same transaction as the insert, serialized against every other
   * creation, so two requests racing for the first account cannot both get
   * in. Throws `SignupsClosedError` when the gate is shut.
   */
  createUser(input: RegisterUserInput, signupsEnabledByConfig: boolean): Promise<number>;

  /**
   * Whether this instance accepts a new account right now: when self-serve
   * signup is switched on by configuration, or when no account exists yet.
   *
   * The second case is how a self-hoster gets the first account onto a fresh
   * instance without SIGNUPS_ENABLED. It closes by itself the moment that
   * account is created, so nothing has to be switched off afterwards.
   *
   * This is the cheap answer for a capability check or an early rejection;
   * `createUser` enforces the same rule where it counts.
   */
  areSignupsOpen(enabledByConfig: boolean): Promise<boolean>;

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

  /**
   * Resolve a verified Google identity to a login or newly-created account.
   * `signupsEnabledByConfig` is passed through to `createUser`, whose gate
   * decides whether a new account may be created.
   */
  findOrCreateGoogleUser(
    identity: GoogleIdentity,
    timezone: string,
    signupsEnabledByConfig: boolean,
  ): Promise<GoogleLoginOutcome>;

  /**
   * Resolve a verified Apple identity to an account: match by Apple user id,
   * fall back to the Apple-verified email (persisting the Apple id so future
   * relay-address logins keep working), and otherwise sign up when
   * `createUser`'s gate allows it. `fullName` is only sent by Apple on the
   * very first authorization.
   */
  findOrCreateAppleUser(
    identity: AppleIdentity,
    fullName: string | undefined,
    timezone: string,
    signupsEnabledByConfig: boolean,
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
