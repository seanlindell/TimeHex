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
  // Blank and placeholder are judged on the trimmed text...
  const trimmed = secret.trim();
  if (trimmed.length === 0) return "is not set";
  if (PLACEHOLDER_SESSION_SECRETS.includes(trimmed) || /change[-_ ]?me/i.test(trimmed)) {
    return "is still the placeholder from .env.example";
  }
  // ...the length on the exact value the session library seals cookies
  // with, so a working key that happens to start or end with a space still
  // boots...
  if (secret.length < MIN_SESSION_SECRET_LENGTH) {
    return `is shorter than ${MIN_SESSION_SECRET_LENGTH} characters`;
  }
  // ...and the pattern checks on the trimmed text again: surrounding
  // whitespace, such as the newline a secret file ends with, makes a patterned
  // key no harder to guess.
  if (new Set(trimmed).size < MIN_SESSION_SECRET_DISTINCT_CHARACTERS) {
    return `uses fewer than ${MIN_SESSION_SECRET_DISTINCT_CHARACTERS} different characters, so it is not random`;
  }
  if (hasShortPeriod(trimmed)) {
    return "is one short sequence repeated, so it is not random";
  }
  return null;
}

/**
 * Whether the value repeats a block at least twice over, the last copy
 * possibly cut short (`abcdefgh` four and a half times). Such a value has
 * enough different characters but is no more random than the block; a random
 * value of this length never has a period of half its length or less.
 */
export function hasShortPeriod(value: string): boolean {
  for (let period = 1; period <= value.length / 2; period++) {
    if (value.slice(period) === value.slice(0, value.length - period)) return true;
  }
  return false;
}

/**
 * Every value that must pass `sessionSecretProblem`, named for the operator.
 * The session key, looked up as nuxt-auth-utils does (`_useSession`): the
 * environment variable named by Nitro's prefix wins whenever it is set, even
 * empty, and only an unset one falls back to the runtime config. And
 * `NUXT_SESSION_PASSWORD` itself, which `AppleAuthService` signs provider
 * link tokens with, whenever it is set and is not already the session key.
 */
export function sessionSecretsToCheck(
  env: Record<string, string | undefined>,
  envPrefix: string | undefined,
  runtimeSessionPassword: unknown,
): { name: string; value: unknown }[] {
  const sessionKey = `${envPrefix || "NUXT_"}SESSION_PASSWORD`;
  const sessionValue = env[sessionKey] !== undefined ? env[sessionKey] : runtimeSessionPassword;
  const secrets: { name: string; value: unknown }[] = [{ name: sessionKey, value: sessionValue }];
  if (sessionKey !== "NUXT_SESSION_PASSWORD" && env.NUXT_SESSION_PASSWORD !== undefined) {
    secrets.push({ name: "NUXT_SESSION_PASSWORD", value: env.NUXT_SESSION_PASSWORD });
  }
  return secrets;
}

/**
 * Resolves the effective session signing secret that nuxt-auth-utils uses:
 * `env[${envPrefix || "NUXT_"}SESSION_PASSWORD]` whenever set (even empty),
 * falling back to `runtimeSessionPassword` only when unset. Returns null when
 * empty or not a string.
 */
export function resolveEffectiveSessionSecret(
  env: Record<string, string | undefined>,
  envPrefix: string | undefined,
  runtimeSessionPassword: unknown,
): string | null {
  const sessionKey = `${envPrefix || "NUXT_"}SESSION_PASSWORD`;
  const value = env[sessionKey] !== undefined ? env[sessionKey] : runtimeSessionPassword;
  return typeof value === "string" && value.length > 0 ? value : null;
}

/** The whole message an operator sees, naming the variable and the fix. */
export function sessionSecretMessage(problem: string, name = "NUXT_SESSION_PASSWORD"): string {
  return `${name} ${problem}. It seals every session cookie, so anyone who can guess it `
    + `can sign in as any account. Set it to a random value of at least ${MIN_SESSION_SECRET_LENGTH} characters, `
    + `for example the output of: openssl rand -base64 32`;
}
