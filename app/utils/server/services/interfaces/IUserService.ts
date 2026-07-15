import type { User } from "~~/shared/types/service/User";
import type { LoginMethodsView } from "~~/shared/types/view/LoginMethodsView";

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

export interface IUserService {
  getUserByEmail(email: string): Promise<User | null>;

  getUserById(userId: number): Promise<User | null>;

  getUsersByEmailOrGoogleId(email: string, googleId: string): Promise<User[]>;

  getUsersByEmailOrAppleId(email: string, appleId: string): Promise<User[]>;

  getUserByAppleId(appleId: string): Promise<User | null>;

  getLoginMethods(userId: number): Promise<LoginMethodsView>;

  createUser(input: RegisterUserInput): Promise<number>;

  linkGoogleAccount(userId: number, googleId: string): Promise<boolean>;

  unlinkGoogleAccount(userId: number): Promise<boolean>;

  linkAppleAccount(userId: number, appleId: string): Promise<boolean>;

  unlinkAppleAccount(userId: number): Promise<boolean>;

  /** Permanently deletes the user and every row they own, in one transaction. */
  deleteAccount(userId: number): Promise<boolean>;
}
