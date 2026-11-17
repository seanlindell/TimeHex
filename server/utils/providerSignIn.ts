/**
 * Shown when a provider sign-in matches a local account whose own email
 * address was never verified (`unverified_account` from `UserService`). The
 * provider proved the address, but the local account did not, so the two are
 * not merged; the account's owner can still reach it with the password.
 */
export function unverifiedAccountMessage(provider: "Google" | "Apple"): string {
  return `An account already uses this email address but has not verified it. `
    + `Sign in with your password and link ${provider} from Settings, or verify the address first.`;
}
