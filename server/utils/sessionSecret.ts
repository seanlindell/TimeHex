/**
 * The rules for `NUXT_SESSION_PASSWORD`, which seals every session cookie and
 * signs the provider link tokens (`AppleAuthService`). Anyone who knows it can
 * forge a session for any account, so a value copied from `.env.example` or
 * otherwise guessable is refused at boot (`server/plugins/00.0.sessionSecret.ts`,
 * hackathon security review S5).
 */

/** nuxt-auth-utils' own minimum, which the old placeholder passed. */
export const MIN_SESSION_SECRET_LENGTH = 32;

/**
 * Fewer distinct characters than this is a pattern, not a random value: 32
 * random hex digits hold about 14 (fewer than 8 happens about once in 10^7
 * draws), base64 more. Catches `aaaa…` and `1212…`.
 */
export const MIN_SESSION_SECRET_DISTINCT_CHARACTERS = 8;

/** Values published in this repository's examples, which therefore cannot be secret. */
export const PLACEHOLDER_SESSION_SECRETS: readonly string[] = [
  "change-me-to-a-random-32+-char-string",
];

/**
 * What is wrong with the secret, as the end of a sentence about it, or null
 * when it will do. It takes `unknown` because the runtime config parses
 * environment values, so `NITRO_SESSION_PASSWORD=123456789` arrives as a number.
 */
export function sessionSecretProblem(secret: unknown): string | null {
  if (secret == null) return "is not set";
  if (typeof secret !== "string") {
    return `is not text (the configuration read it as a ${typeof secret}); quote it or use a random value`;
  }
  const value = secret.trim();
  if (value.length === 0) return "is not set";
  if (PLACEHOLDER_SESSION_SECRETS.includes(value) || /change[-_ ]?me/i.test(value)) {
    return "is still the placeholder from .env.example";
  }
  if (value.length < MIN_SESSION_SECRET_LENGTH) {
    return `is shorter than ${MIN_SESSION_SECRET_LENGTH} characters`;
  }
  if (new Set(value).size < MIN_SESSION_SECRET_DISTINCT_CHARACTERS) {
    return `uses fewer than ${MIN_SESSION_SECRET_DISTINCT_CHARACTERS} different characters, so it is not random`;
  }
  // A block typed once and repeated (`abcdefgh` four times) has enough
  // different characters but is no more random than the block. A random
  // value of this length never repeats exactly.
  if (/^(.+?)\1+$/s.test(value)) {
    return "is one short sequence repeated, so it is not random";
  }
  return null;
}

/** The whole message an operator sees, naming the fix. */
export function sessionSecretMessage(problem: string): string {
  return `NUXT_SESSION_PASSWORD ${problem}. It seals every session cookie, so anyone who can guess it `
    + `can sign in as any account. Set it to a random value of at least ${MIN_SESSION_SECRET_LENGTH} characters, `
    + `for example the output of: openssl rand -base64 32`;
}
