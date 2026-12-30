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
  timezone?: unknown;
};

export type GoogleIdentity = {
  GoogleUserId: string;
  Email: string;
  EmailVerified: boolean;
  Username: string;
};

export type ProviderLinkOutcome = "linked" | "conflict";

export type ProviderUnlinkOutcome = "unlinked" | "already_unlinked" | "only_method" | "not_found";

/** Thrown by `createUser` when the instance is not accepting a new account. */
export class SignupsClosedError extends Error {
  constructor() {
    super("Not accepting signups right now.");
    this.name = "SignupsClosedError";
  }
}

/**
 * Thrown by `deleteAccount` while the billing provider still bills the
 * account's subscription: deleting the account would not stop the charges.
 */
export class AccountStillSubscribedError extends Error {
  constructor() {
    super("The account still has a live subscription.");
    this.name = "AccountStillSubscribedError";
  }
}

/**
 * Thrown by `deleteAccount` when the billing provider could not confirm that
 * nothing will be charged once the account is gone: it did not answer, has a
 * payment in progress, or the account's billing changed meanwhile. Nothing is
 * deleted; trying again later is the remedy.
 */
export class AccountBillingUnconfirmedError extends Error {
  constructor() {
    super("The billing provider could not confirm the account is not billed.");
    this.name = "AccountBillingUnconfirmedError";
  }
}

/**
 * Thrown by `deleteAccount` when a confirmation code was required for an
 * OAuth-only account and the code is missing, invalidated (for example by an
 * overlapping email change), or expired once the deletion locks are held.
 */
export class InvalidAccountDeletionTokenError extends Error {
  constructor() {
    super("Invalid account deletion token");
    this.name = "InvalidAccountDeletionTokenError";
  }
}

/**
 * Whether a signed-in caller's account may make a request: gone, or there and
 * possibly suspended. Read on every session request, from one row.
 */
export type AccountAccess =
  | { Exists: false }
  | {
    Exists: true;
    /** Epoch ms the active suspension ends, or null when there is none. */
    SuspendedUntil: number | null;
    /**
     * The account's current `session_version` (#287). A session cookie
     * stamped with any other version was issued before a password reset or
     * change ended it.
     */
    SessionVersion: number;
  };

export type AccountDeletionOutcome = {
  /**
   * The account had an Apple ID linked and its token was not revoked, because
   * none was stored or Apple did not accept it. TimeHex stays listed in the
   * person's Apple Account until they remove it there themselves.
   */
  AppleAccessRemains: boolean;
};

export type DeleteAccountOptions = {
  /**
   * When provided, `deleteAccount` verifies this active, unexpired confirmation
   * code inside its transaction after acquiring the account locks and before
   * performing any destructive writes.
   */
  deletionToken?: string | null;
};

/**
 * The outcome of resolving a Google identity to a local account.
 *
 * `unverified_account`: the provider's verified email matches a local account
 * whose own address was never verified. Signing in there would hand the
 * provider identity to whoever created that account, so it is refused; the
 * account's owner signs in with the password and links the provider from
 * Settings.
 */
export type GoogleLoginOutcome =
  | { Status: "ok"; UserId: number; Username: string; Email: string; EmailVerified: boolean; SessionVersion: number }
  | { Status: "signups_disabled" }
  | { Status: "identity_conflict" }
  | { Status: "unverified_account" };

/** The outcome of resolving a verified Apple identity to a local account. */
export type AppleLoginOutcome =
  | { Status: "ok"; UserId: number; Username: string; Email: string; EmailVerified: boolean; SessionVersion: number }
  | { Status: "signups_disabled" }
  | { Status: "email_missing" }
  | { Status: "identity_conflict" }
  | { Status: "unverified_account" };

export interface IUserService {
  getUserByEmail(email: string): Promise<User | null>;

  /** All accounts matching canonicalized email, for callers that must disambiguate legacy collisions. */
  getUsersByEmail(email: string): Promise<User[]>;

  getUserById(userId: number): Promise<User | null>;

  /**
   * The epoch-ms instant this account is suspended until, or null when it is
   * not suspended (including when a past suspension has already lapsed).
   */
  getActiveSuspension(userId: number): Promise<number | null>;

  /**
   * Whether the account still exists and, if so, its active suspension. A
   * session cookie outlives the account it names, so this is what tells a
   * deleted account's other sessions apart from a live one.
   */
  getAccountAccess(userId: number): Promise<AccountAccess>;

  /**
   * Replace the account's password with `newPasswordHash`, provided the
   * stored hash is still `currentPasswordHash` (the one the caller verified
   * the current password against), and end every other sign-in by raising
   * the session version. Outstanding reset links are cancelled with it. API
   * keys are kept: the owner is signed in and sees them on the same page.
   * Returns the new session version, for the caller to stamp into its own
   * session, or null when the password changed in the meantime.
   */
  changePassword(userId: number, currentPasswordHash: string, newPasswordHash: string): Promise<number | null>;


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
   * `sessionVersion` is the version of the session asking (#287): the claim
   * is made only while the account is still at it, so a session a password
   * reset ends cannot re-link a provider the reset just removed.
   */
  tryLinkGoogleAccount(
    userId: number,
    identity: Pick<GoogleIdentity, "GoogleUserId" | "Email" | "EmailVerified">,
    sessionVersion: number,
  ): Promise<ProviderLinkOutcome>;

  /**
   * Unlink Google from the account only while another sign-in method
   * (password or Apple) remains, in one atomic conditional update (ACC-15).
   */
  unlinkGoogleAccount(userId: number): Promise<ProviderUnlinkOutcome>;

  /**
   * Unlink Apple from the account only while another sign-in method
   * (password or Google) remains, in one atomic conditional update (ACC-15),
   * and revoke the Apple tokens stored for it.
   */
  unlinkAppleAccount(userId: number): Promise<ProviderUnlinkOutcome>;

  /**
   * Link an Apple identity with the same provider-id and verified-email
   * ownership rules as Google. Linking is a no-op when already linked here.
   */
  tryLinkAppleAccount(userId: number, identity: AppleIdentity, sessionVersion: number): Promise<ProviderLinkOutcome>;

  /**
   * Resolve a verified Google identity to a login or newly-created account.
   * `signupsEnabledByConfig` is passed through to `createUser`, whose gate
   * decides whether a new account may be created.
   */
  findOrCreateGoogleUser(
    identity: GoogleIdentity,
    timezone: string | undefined,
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
    timezone: unknown,
    signupsEnabledByConfig: boolean,
  ): Promise<AppleLoginOutcome>;

  /**
   * Permanently deletes the user and every row they own, in one transaction.
   * Throws `AccountStillSubscribedError` while the billing provider still
   * bills the account, `AccountBillingUnconfirmedError` when that could not
   * be established (see `IBillingService.clearForDeletion`), or
   * `InvalidAccountDeletionTokenError` when `options.deletionToken` is passed
   * and no longer valid once the transaction holds the account locks.
   * Removes the violation-log rows keyed on the account's id or email with
   * it, and clears the rate limiters' counters for both once it commits. Then
   * revokes the account's Sign in with Apple tokens; a failure there does not
   * undo or fail the deletion, and is what the outcome reports.
   */
  deleteAccount(userId: number, options?: DeleteAccountOptions): Promise<AccountDeletionOutcome>;
}
