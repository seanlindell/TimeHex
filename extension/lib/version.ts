import { RequestFailedError, type TimeHexApi } from "./api";
import { serverDisplayName } from "./server";

/*
 * The extension's side of the version check. The server's side, and the rules
 * for both, are at the top of `shared/api/changelog.ts`; read them before
 * changing either number.
 */

/**
 * The newest API version the extension was written against. Raise it once the
 * extension has stopped using everything deprecated up to that version: a
 * server that has removed those things goes by this number.
 */
export const BUILT_FOR_API_VERSION = 5;

/**
 * The oldest server the extension still works with. Raise it only when the
 * extension can't do without something a later version added.
 *
 * 1, because it needs the trigger routes and counts on the server to check
 * the timer it names with a change (`expectedStartTime`). A server from
 * before versioning may lack the first and ignore the second. `ClockFormat`,
 * added later, it does without.
 */
export const OLDEST_SERVER_API_VERSION = 1;

export type ServerVersion = { ApiVersion: number; MinimumClientApiVersion: number };

/** Why the extension and a server don't fit, worded for the person; null when they do. */
export function versionMismatch(server: string, version: ServerVersion): string | null {
	const name = serverDisplayName(server);
	if (BUILT_FOR_API_VERSION < version.MinimumClientApiVersion) {
		return import.meta.env.BROWSER === "safari"
			? `${name} no longer works with this version of the extension. Update the TimeHex app that carries it from the App Store.`
			: `${name} no longer works with this version of the extension. Update it from your browser's extension store.`;
	}
	if (version.ApiVersion < OLDEST_SERVER_API_VERSION) {
		const has = version.ApiVersion === 0 ? "is older than that" : `has version ${version.ApiVersion}`;
		return `The extension needs a TimeHex server with API version ${OLDEST_SERVER_API_VERSION} or later, and ${name} ${has}. Whoever runs it needs to update it.`;
	}
	return null;
}

/**
 * Asks the server for its version. Undefined when it can't be told (offline,
 * a timeout, an error), which callers treat as no answer at all: a check that
 * failed never stops anything, and never lifts a mismatch already found.
 */
export async function readVersionMismatch(api: TimeHexApi): Promise<string | null | undefined> {
	try {
		return versionMismatch(api.server, await readVersion(api));
	} catch {
		return undefined;
	}
}

async function readVersion(api: TimeHexApi): Promise<ServerVersion> {
	try {
		const version = await api.getVersion();
		if (!Number.isInteger(version?.ApiVersion) || !Number.isInteger(version?.MinimumClientApiVersion)) throw new Error("Not a version");
		return version;
	} catch (error) {
		// A server from before versioning, or a proxy whose TimeHex is
		// restarting. Only the first also answers its health check.
		if (error instanceof RequestFailedError && error.status === 404 && await api.health()) {
			return { ApiVersion: 0, MinimumClientApiVersion: 0 };
		}
		throw error;
	}
}
