/**
 * Coming back to a page after signing in, whichever way the person signs in.
 *
 * Every sign-in path — the password form, Google, Apple, a new signup — ends
 * on `/dashboard`, and the OAuth ones round-trip through another site, so a
 * `?redirect=` would have to survive the provider and the server's own
 * redirects. Instead the page that needs the person signed in (the browser
 * extension's `/connect`, an AI assistant's `/oauth/authorize`) remembers itself in this tab's `sessionStorage`,
 * which survives those round trips within the tab, and the dashboard sends
 * the person back on arrival.
 *
 * Only paths under `ALLOWED_PREFIXES` are ever returned to, and only for a few
 * minutes, so a stale or planted entry cannot send anyone anywhere else.
 */
const STORAGE_KEY = "timehex.signInReturn";
const LIFETIME_MS = 15 * 60 * 1000;
const ALLOWED_PREFIXES = ["/connect?", "/connect/", "/oauth/authorize?"];

function isAllowedPath(path: unknown): path is string {
	return typeof path === "string" && ALLOWED_PREFIXES.some((prefix) => path.startsWith(prefix)) && !path.startsWith("//");
}

export function useSignInReturn() {
	function remember(path: string): void {
		if (!import.meta.client || !isAllowedPath(path)) return;
		try {
			sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ path, at: Date.now() }));
		} catch {
			// Storage refused (private mode, quota): the person signs in and
			// starts again from the extension or app, which is all this saves.
		}
	}

	/** The path to return to, once; null when there is none or it is stale. */
	function take(): string | null {
		if (!import.meta.client) return null;
		try {
			const raw = sessionStorage.getItem(STORAGE_KEY);
			sessionStorage.removeItem(STORAGE_KEY);
			if (raw == null) return null;
			const saved = JSON.parse(raw) as { path?: unknown; at?: unknown };
			const fresh = typeof saved.at === "number" && Date.now() - saved.at < LIFETIME_MS && saved.at <= Date.now();
			return fresh && isAllowedPath(saved.path) ? saved.path : null;
		} catch {
			return null;
		}
	}

	return { remember, take };
}
