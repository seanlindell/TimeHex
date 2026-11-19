/**
 * Shown when a provider sign-in matches a local account whose own email
 * address was never verified (`unverified_account` from `UserService`). The
 * provider proved the address, but the local account did not, so the two are
 * not merged; the account's owner can still reach it with the password.
 *
 * It must not suggest verifying the address. The reader controls the inbox,
 * and signup already mailed it a verification link for that account; if
 * someone else created the account, verifying it would make the next
 * provider sign-in merge into it, which is the takeover this check prevents.
 */
export function unverifiedAccountMessage(provider: "Google" | "Apple"): string {
  return `An account already uses this email address but has not verified it. `
    + `If the account is yours, sign in with your password and link ${provider} from Settings. `
    + `If you did not create it, do not verify it, and contact the administrator of this site.`;
}
