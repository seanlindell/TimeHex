import { browser } from "wxt/browser";
import { describeError, RequestFailedError, SignedOutError, TimeHexApi } from "./api";
import { apiFor, currentAccount, forgetAccount, refreshCache } from "./account";
import { normalizeServerAddress, ServerAddressError } from "./server";
import {
	browserNameFrom,
	connectUrl,
	createConnectRequest,
	describeThisBrowser,
	isConnectRequestLive,
	parsePastedCode,
	readConnectResult,
	type ConnectRequest,
} from "./pkce";
import { accountItem, pendingConnectItem } from "./storage";
import { syncTriggers } from "./triggers";
import { readVersionMismatch } from "./version";

export class ConnectError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "ConnectError";
	}
}

async function checkServer(server: string): Promise<void> {
	const api = new TimeHexApi({ server, apiKey: null });
	let healthy: boolean;
	try {
		healthy = await api.health();
	} catch (error) {
		throw new ConnectError(error instanceof RequestFailedError && error.status === 404
			? "There's no TimeHex server at that address."
			: describeError(error));
	}
	if (!healthy) throw new ConnectError("That TimeHex server is starting up or can't reach its database. Try again shortly.");
	const mismatch = await readVersionMismatch(api);
	if (mismatch != null) throw new ConnectError(mismatch);
}

function readServer(input: string): string {
	try {
		return normalizeServerAddress(input);
	} catch (error) {
		if (error instanceof ServerAddressError) throw new ConnectError(error.message);
		throw error;
	}
}

export function thisBrowserName(): string {
	return describeThisBrowser(navigator.userAgent, browserNameFrom(navigator.userAgent));
}

/**
 * Starts signing in: checks a TimeHex server this extension fits answers at
 * the address, then opens its `/connect` page in a new tab. The background finishes once that
 * tab reaches `/connect/done` (`finishConnectFromTab`); a person whose
 * browser does not report it can paste the code instead (`finishConnectWithCode`).
 */
export async function startConnect(serverInput: string): Promise<ConnectRequest> {
	const server = readServer(serverInput);
	await checkServer(server);
	const request = createConnectRequest(server, thisBrowserName());
	await pendingConnectItem.setValue(request);
	await browser.tabs.create({ url: await connectUrl(request) });
	return request;
}

async function exchange(request: ConnectRequest, code: string): Promise<void> {
	const api = new TimeHexApi({ server: request.server, apiKey: null });
	let result;
	try {
		result = await api.exchangeCode(code, request.verifier);
	} catch (error) {
		throw new ConnectError(describeError(error));
	}
	if (!result.Success || result.ResponseObject == null) {
		throw new ConnectError(result.Message || "The sign-in code didn't work. Start again.");
	}

	// Signing in to an account replaces whatever this browser was signed in to.
	const previous = await currentAccount();
	await pendingConnectItem.setValue(null);
	await forgetAccount();
	await accountItem.setValue({
		server: request.server,
		apiKey: result.ResponseObject.Key,
		keyId: result.ResponseObject.Id,
		clientName: request.clientName,
		connectedAt: Date.now(),
	});
	// Not awaited: the sign-in is done once the key is stored, and the pages
	// pick these up from storage as they land.
	void (async () => {
		if (previous != null) await revokeQuietly(previous.server, previous.apiKey, previous.keyId);
		await Promise.all([syncTriggers(), refreshCache({ flow: true, today: true, catalog: true, force: true })]);
	})();
}

/**
 * Called by the background for every tab address it sees: finishes the
 * pending sign-in when the address is its `/connect/done` page. Returns the
 * outcome, or null when the address had nothing to do with signing in.
 */
export async function finishConnectFromTab(address: string | undefined): Promise<{ ok: true } | { ok: false; message: string } | null> {
	const request = await pendingConnectItem.getValue();
	if (!isConnectRequestLive(request)) return null;
	const code = readConnectResult(request, address);
	if (code == null) return null;
	try {
		await exchange(request, code);
		return { ok: true };
	} catch (error) {
		await pendingConnectItem.setValue(null);
		return { ok: false, message: error instanceof ConnectError ? error.message : describeError(error) };
	}
}

export async function finishConnectWithCode(text: string): Promise<void> {
	const request = await pendingConnectItem.getValue();
	if (!isConnectRequestLive(request)) throw new ConnectError("Start signing in again: the last attempt has expired.");
	const code = parsePastedCode(text);
	if (code == null) throw new ConnectError("That isn't a sign-in code. Copy the whole code from the page.");
	await exchange(request, code);
}

export async function cancelConnect(): Promise<void> {
	await pendingConnectItem.setValue(null);
}

/**
 * Signs in with an API key made in TimeHex (Settings, API Keys), for anyone
 * who prefers that to the browser sign-in. The key must be able to edit,
 * because the extension starts and stops timers.
 */
export async function connectWithApiKey(serverInput: string, keyInput: string): Promise<void> {
	const server = readServer(serverInput);
	const apiKey = keyInput.trim();
	if (apiKey.length === 0) throw new ConnectError("Paste an API key.");
	await checkServer(server);

	const api = new TimeHexApi({ server, apiKey });
	try {
		await api.getTimezone();
	} catch (error) {
		if (error instanceof SignedOutError) throw new ConnectError("TimeHex didn't accept that API key.");
		throw new ConnectError(describeError(error));
	}

	await pendingConnectItem.setValue(null);
	await forgetAccount();
	// The id isn't known for a pasted key, so signing out leaves it in place.
	await accountItem.setValue({ server, apiKey, keyId: null, clientName: "API key", connectedAt: Date.now() });
	void Promise.all([syncTriggers(), refreshCache({ flow: true, today: true, catalog: true, force: true })]);
}

async function revokeQuietly(server: string, apiKey: string, keyId: number | null): Promise<void> {
	if (keyId == null) return;
	try {
		await new TimeHexApi({ server, apiKey }).deleteApiKey(keyId);
	} catch {
		// Already revoked, or offline: the key can still be deleted in TimeHex's settings.
	}
}

/** Signs out, revoking the key the sign-in made. This browser's own triggers are kept. */
export async function signOut(): Promise<void> {
	const account = await currentAccount();
	await forgetAccount();
	if (account != null) await revokeQuietly(account.server, account.apiKey, account.keyId);
}

export { apiFor };
