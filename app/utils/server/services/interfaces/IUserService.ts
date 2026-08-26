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

/** The outcome of resolving a verified Apple identity to a local account. */
export type AppleLoginOutcome =
  | { Status: "ok"; UserId: number; Username: string; Email: string; EmailVerified: boolean }
  | { Status: "signups_disabled" }
  | { Status: "email_missing" };

export interface IUserService {
  getUserByEmail(email: string): Promise<User | null>;

  getUserById(userId: number): Promise<User | null>;

  getUsersByEmailOrGoogleId(email: string, googleId: string): Promise<User[]>;

  getUsersByEmailOrAppleId(email: string, appleId: string): Promise<User[]>;

  getUserByAppleId(appleId: string): Promise<User | null>;

  /**
   * The epoch-ms instant this account is suspended until, or null when it is
   * not suspended (including when a past suspension has already lapsed).
   */
  getActiveSuspension(userId: number): Promise<number | null>;

  getLoginMethods(userId: number): Promise<LoginMethodsView>;

  createUser(input: RegisterUserInput): Promise<number>;

  linkGoogleAccount(userId: number, googleId: string): Promise<boolean>;

  unlinkGoogleAccount(userId: number): Promise<boolean>;

  linkAppleAccount(userId: number, appleId: string): Promise<boolean>;

  unlinkAppleAccount(userId: number): Promise<boolean>;

  /**
   * Link `appleId` to `userId` unless it already belongs to a different user.
   * Linking is a no-op when the id is already on this user.
   */
  tryLinkAppleAccount(userId: number, appleId: string): Promise<"linked" | "already_linked_to_other">;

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
}
