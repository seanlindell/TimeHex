/**
 * What the app needs to know to send email: the provider key, the address
 * the mail comes from, and the address its links open.
 *
 * It lives here rather than in `server/utils/integrations.ts` because the mail
 * services (`app/utils/server/services`) need it too and cannot use Nitro's
 * auto-imports; `isEmailDeliveryConfigured()` there delegates to this file, so
 * endpoints and services always agree. The variables are read on every call,
 * never cached at import.
 */

/** The hosted instance's values, used when `APP_URL` / `EMAIL_FROM` are unset. */
export const DEFAULT_APP_URL = "https://timehex.net";
export const DEFAULT_EMAIL_FROM = "TimeHex <timehex@notifications.timehex.net>";

function setting(name: "RESEND_API_KEY" | "APP_URL" | "EMAIL_FROM"): string {
	return (process.env[name] ?? "").trim();
}

/**
 * The public address of this instance, without a trailing slash, for links in
 * emails. Null when `APP_URL` is set but is not an absolute http(s) URL:
 * falling back to the default would mail one-time tokens that open somebody
 * else's site.
 */
export function getAppUrl(): string | null {
	const configured = setting("APP_URL");
	if (configured.length === 0) {
		return process.env.NODE_ENV === "development" ? "https://localhost:3000" : DEFAULT_APP_URL;
	}

	let url: URL;
	try {
		url = new URL(configured);
	} catch {
		return null;
	}
	if (url.protocol !== "https:" && url.protocol !== "http:") return null;

	return `${url.origin}${url.pathname}`.replace(/\/+$/, "");
}

/** The `From` of every email. The provider decides whether it may be used. */
export function getEmailFrom(): string {
	return setting("EMAIL_FROM") || DEFAULT_EMAIL_FROM;
}

/** True when email can be sent: a Resend key is present and `APP_URL` is usable. */
export function isEmailConfigured(): boolean {
	return setting("RESEND_API_KEY").length > 0 && getAppUrl() != null;
}

/**
 * What is wrong with the email settings, for the boot log. A send that fails
 * later only logs the provider's status code, so this is where an operator
 * learns which variable to fix. Empty when email is off.
 */
export function emailConfigProblems(): string[] {
	if (setting("RESEND_API_KEY").length === 0) return [];

	if (getAppUrl() == null) {
		return ["APP_URL is not an absolute http(s) URL such as https://time.example.org, so email is switched off."];
	}

	const hasAppUrl = setting("APP_URL").length > 0;
	const hasEmailFrom = setting("EMAIL_FROM").length > 0;
	if (hasEmailFrom && !hasAppUrl) {
		return [`EMAIL_FROM is set but APP_URL is not, so links in emails open ${getAppUrl()}.`];
	}
	if (hasAppUrl && !hasEmailFrom) {
		return [`APP_URL is set but EMAIL_FROM is not, so emails are sent from ${DEFAULT_EMAIL_FROM}, which Resend refuses unless your account owns that domain.`];
	}
	return [];
}
