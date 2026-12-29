// Capability checks for the optional third-party integrations.
//
// A self-hosted instance only needs DATABASE_URL and NUXT_SESSION_PASSWORD;
// email, CAPTCHA and the OAuth providers are all optional. These helpers are
// the single place that decides whether one of them is configured, so
// endpoints can degrade (skip the check, hide the button, explain the missing
// feature) instead of failing on an unset environment variable.
//
// They live in server/utils (Nitro auto-imports, server bundle only) because
// the Turnstile helper needs the `verifyTurnstileToken` auto-import and none
// of this should ever reach the browser.

import type { H3Event } from "h3";
import { isEmailConfigured } from "~~/shared/server/emailConfig";
import { logServerError } from "~~/shared/server/errorLog";
import { apnsConfigFromEnv } from "~~/app/utils/server/push/apnsConfig";

/**
 * True when transactional email can be sent: a Resend API key is present and
 * `APP_URL`, if set, is a usable address for the links. The mail services
 * guard on the same check (`shared/server/emailConfig.ts`).
 */
export function isEmailDeliveryConfigured(): boolean {
	return isEmailConfigured();
}

/** True when Google OAuth credentials are present. */
export function isGoogleOAuthConfigured(): boolean {
	return (
		(process.env.NUXT_OAUTH_GOOGLE_CLIENT_ID ?? "").trim().length > 0 &&
		(process.env.NUXT_OAUTH_GOOGLE_CLIENT_SECRET ?? "").trim().length > 0
	);
}

/** True when every value the web Sign in with Apple flow needs is present. */
export function isAppleWebOAuthConfigured(): boolean {
	return [
		process.env.NUXT_OAUTH_APPLE_CLIENT_ID,
		process.env.NUXT_OAUTH_APPLE_TEAM_ID,
		process.env.NUXT_OAUTH_APPLE_KEY_ID,
		process.env.NUXT_OAUTH_APPLE_PRIVATE_KEY,
		process.env.NUXT_OAUTH_APPLE_REDIRECT_URL,
	].every((value) => (value ?? "").trim().length > 0);
}

/**
 * True when timer changes can be pushed to the iOS app: the APNs signing key
 * is all there and `APNS_ENVIRONMENT`, if set, is a known one.
 */
export function isApnsConfigured(): boolean {
	return apnsConfigFromEnv() !== null;
}

/**
 * `@nuxtjs/turnstile` writes both keys into the runtime config (empty by
 * default in `nuxt.config.ts` so dev and production both stay opt-in); the
 * environment variables are read as well so a container built without them
 * still picks them up at boot.
 */
/**
 * The billing provider's webhook secret is set, so `/api/billing/webhook`
 * accepts signed deliveries. `PaddleBillingService` guards on the same value
 * internally; this is the endpoint-side check.
 */
export function isBillingConfigured(): boolean {
	return (process.env.PADDLE_WEBHOOK_SECRET ?? "").trim().length > 0;
}

const warnedNonStringTurnstileKeys = new Set<string>();

function runtimeString(keyName: string, configValue: unknown, envValue: string | undefined): string {
	if (typeof configValue === "string") {
		return configValue.trim();
	}
	// Nitro parses env literals like `false`, `0`, or `123` into non-strings in
	// runtime config. Real Cloudflare Turnstile keys are always strings (`0x…`,
	// `1x…`, etc.), so treat a non-string config value as unset rather than
	// throwing on `.trim()` or falling back to raw `process.env` (which would
	// read `"false"`), and warn once so misconfiguration shows up in server logs.
	if (configValue !== undefined && configValue !== null) {
		if (!warnedNonStringTurnstileKeys.has(keyName)) {
			warnedNonStringTurnstileKeys.add(keyName);
			console.warn(`turnstile: ignoring non-string ${keyName} (${typeof configValue}); Turnstile treated as unconfigured`);
		}
		return "";
	}
	return (envValue ?? "").trim();
}

function turnstileKeys(event?: H3Event): { siteKey: string; secretKey: string } {
	// Cast because the module ships no runtime-config type augmentation, so the
	// generated types don't necessarily carry these keys.
	const config = useRuntimeConfig(event) as unknown as {
		turnstile?: { secretKey?: unknown };
		public?: { turnstile?: { siteKey?: unknown } };
	};

	return {
		siteKey: runtimeString("NUXT_PUBLIC_TURNSTILE_SITE_KEY", config.public?.turnstile?.siteKey, process.env.NUXT_PUBLIC_TURNSTILE_SITE_KEY),
		secretKey: runtimeString("NUXT_TURNSTILE_SECRET_KEY", config.turnstile?.secretKey, process.env.NUXT_TURNSTILE_SECRET_KEY),
	};
}

/**
 * True only when *both* Turnstile keys are present. A half-configured
 * instance counts as unconfigured on purpose: with only a secret key the
 * widget can't render but verification would still be demanded, which would
 * make the forms permanently unsubmittable.
 */
export function isTurnstileConfigured(event?: H3Event): boolean {
	const { siteKey, secretKey } = turnstileKeys(event);

	return siteKey.length > 0 && secretKey.length > 0;
}

/**
 * Verifies a Turnstile token, or passes when Turnstile is not configured.
 *
 * Without a secret key Cloudflare rejects every token, which would make the
 * web signup and password-reset forms permanently unsubmittable on an
 * instance that never set the keys up. Turnstile is an advisory filter rather
 * than a security boundary here (the rate limits are the boundary — see
 * docs/ios-roadmap.md), so skipping it when unconfigured is safe.
 */
export async function verifyTurnstileIfConfigured(token: unknown, event?: H3Event): Promise<boolean> {
	if (!isTurnstileConfigured(event)) {
		return true;
	}

	if (typeof token !== "string" || token.length === 0) {
		return false;
	}

	try {
		const response: { success?: unknown } | null | undefined = await verifyTurnstileToken(token, event);

		// Only an explicit success passes: a reply without one (a proxy's
		// error page, a changed API) must not read as a pass (#286, SEC2-4).
		return response?.success === true;
	} catch (error) {
		logServerError("Turnstile verification failed", error, event);

		return false;
	}
}
