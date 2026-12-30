/**
 * What has changed in the API, and the two numbers clients check before they
 * talk to a server (`GET /api/version`). Both numbers are derived from this
 * list, so neither can move without an entry saying why.
 *
 * Every client keeps two numbers of its own: the API version it was built for,
 * and the oldest server version it still works with. A client and a server fit
 * when the client's version is at least the server's
 * `MINIMUM_CLIENT_API_VERSION` (otherwise the app needs an update) and the
 * server's `API_VERSION` is at least the client's oldest supported version
 * (otherwise the server does). A server without the endpoint predates
 * versioning: version 0. A 404 alone doesn't prove that, since a proxy answers
 * one too while TimeHex restarts, so clients also check that another public
 * route answers.
 *
 * Each client reads the version before it signs in and again whenever it comes
 * to the front, and stops at an update screen while the two don't fit. A read
 * that fails (offline, a timeout, an error) changes nothing: it never blocks a
 * client, because it says nothing about the version, and it never lifts a
 * mismatch the server's last answer established.
 *
 * The clients keep their numbers in `ServerCompatibility.swift` (iOS),
 * `ServerCompatibility.kt` (Android) and `extension/lib/version.ts`.
 *
 * Changing the API:
 *
 * - Add an entry at the top, one version higher than the last. One entry per
 *   pull request is enough, whatever it changes.
 * - Run `pnpm api:contract` to record the new shape.
 *   `test/openapi/apiContract.test.ts` fails until both are done.
 * - Something a client already in use would trip over never changes in place.
 *   Add the new form next to the old one and mark the old one `deprecated`; at
 *   least `API_SUPPORT_MONTHS` later, take it out with a `removed` change
 *   naming the version that deprecated it. That is what raises the minimum.
 *
 * What a client trips over is more than a missing field: a new required
 * request field, a new value in a response's enum (a client may decode the
 * enum strictly), a value that becomes nullable, and the same field coming to
 * mean something else. No test sees that last one, so it is yours to add.
 *
 * Keep this file free of imports: the docs page and the server both load it,
 * and other clients can by relative path.
 */

/** How long the server keeps answering the old way after a replacement ships. */
export const API_SUPPORT_MONTHS = 6;

export type ApiChange = {
	/**
	 * - `added`: something new; existing clients are unaffected.
	 * - `changed`: a difference existing clients can live with.
	 * - `deprecated`: still works, but will be removed. Say what to use instead.
	 */
	kind: "added" | "changed" | "deprecated";
	/** Shown on the API documentation page. Put code in `backticks`. */
	text: string;
} | {
	/** Stopped working. */
	kind: "removed";
	text: string;
	/**
	 * The version that deprecated it and shipped the replacement: clients built
	 * for an older one are no longer supported.
	 */
	deprecatedIn: number;
	/** Set for a security fix, which need not wait and may name its own version. */
	security?: true;
};

export type ApiVersionEntry = {
	version: number;
	/** The day it was merged, `yyyy-MM-dd`. */
	date: string;
	changes: ApiChange[];
};

/** Newest first. */
export const API_CHANGELOG: readonly ApiVersionEntry[] = [
	{
		version: 7,
		date: "2026-12-29",
		changes: [
			{
				kind: "added",
				text: "`POST /api/user/settings` is now covered by these version rules, because the phone apps use it to change the account's settings. It works as it did before: send `partial: true` with only the fields to change.",
			},
		],
	},
	{
		version: 6,
		date: "2026-12-29",
		changes: [{
			kind: "added",
			text: "`GET /api/auth/providers` reports `NativeConnect` when the browser can return a sign-in code to the Android and iOS apps.",
		}],
	},
	{
		version: 5,
		date: "2026-12-29",
		changes: [
			{
				kind: "added",
				text: "`GET /api/user/settings` returns `ClockFormat`, how the account shows times of day: `automatic`, `12_hour` or `24_hour`. Treat `automatic`, and a server that sends no `ClockFormat`, as the device's own setting. The data export carries it with the other settings.",
			},
		],
	},
	{
		version: 4,
		date: "2026-12-29",
		changes: [
			{
				kind: "added",
				text: "`GET /api/user/day-bounds` also answers `Zones`: the time zones the account has been in and when each began, so a client can show an older day on the clock it was lived by.",
			},
		],
	},
	{
		version: 3,
		date: "2026-12-28",
		changes: [
			{
				kind: "added",
				text: "`POST /api/auth/apple` accepts `authorizationCode`, the code Apple returns with the identity token. With it, the server can revoke the Sign in with Apple authorization when the account is deleted.",
			},
			{
				kind: "changed",
				text: "`POST /api/user/deleteAccount` can answer a successful deletion with text in `ResponseObject`: what is left for the person to do when Sign in with Apple could not be revoked. It was always null before.",
			},
		],
	},
	{
		version: 2,
		date: "2026-12-28",
		changes: [
			{
				kind: "added",
				text: "`GET /api/auth/methods`, `POST /api/email/startAccountDeletion` and `POST /api/user/deleteAccount` are now covered by these version rules, because the iOS app uses them to delete an account. They work as they did before.",
			},
		],
	},
	{
		version: 1,
		date: "2026-12-28",
		changes: [
			{
				kind: "added",
				text: "`GET /api/version`, which reports the server's API version and the oldest client it supports. Version 1 is the API as it stood when versioning began. A server that answers 404 here is older than that; treat it as version 0.",
			},
		],
	},
];

export function currentApiVersion(changelog: readonly ApiVersionEntry[]): number {
	return Math.max(...changelog.map((entry) => entry.version));
}

/** The version that deprecated the most recently deprecated thing that is now gone; 1 while nothing is. */
export function minimumClientApiVersion(changelog: readonly ApiVersionEntry[]): number {
	return Math.max(1, ...changelog.flatMap((entry) =>
		entry.changes.flatMap((change) => (change.kind === "removed" ? [change.deprecatedIn] : [])),
	));
}

/** The API version this server speaks. */
export const API_VERSION = currentApiVersion(API_CHANGELOG);

/** The oldest version a client may have been built for and still work here. */
export const MINIMUM_CLIENT_API_VERSION = minimumClientApiVersion(API_CHANGELOG);
