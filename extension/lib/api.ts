import type { ApiVersionView } from "../../shared/types/view/ApiVersionView";
import type { BrowserTriggerView } from "../../shared/types/view/BrowserTriggerView";
import type { CurrentFlowView } from "../../shared/types/view/CurrentFlowView";
import type { GoalProgressView } from "../../shared/types/view/GoalProgressView";
import type { BucketTotalView } from "../../shared/types/view/BucketTotalView";
import type { DayBoundsView } from "../../shared/types/view/DayBoundsView";
import type { SettingsView } from "../../shared/types/view/SettingsView";
import type { UserTimezoneView } from "../../shared/types/view/UserTimezoneView";
import type { NewApiKeyView } from "../../shared/types/view/NewApiKeyView";
import type { TriggerDefinition } from "../../shared/triggers/definition";

/** The server's answer to a POST: whether it happened, why not, and any data. */
export type ActionResult<T> = { Success: boolean; Message: string; ResponseObject: T };

export type Bucket = { Id: number; Name: string; Code: string; Color: string; Deleted: boolean };
export type Tag = { Id: number; Name: string; Code: string; Color: string };
export type Goal = { Id: number; Name: string; Code: string; Color: string };
export type CurrentFlow = CurrentFlowView & { ServerTime?: number };
/** Today's goals and the day's percentage (two decimals), the running timer included. */
export type TodayProgress = { Goals: GoalProgressView[]; Percentage: number };
export type { BrowserTriggerView, BucketTotalView, DayBoundsView };

export type BrowserTriggerRefusal = "invalid" | "limit" | "exists" | "not_found" | "conflict";
export type BrowserTriggerSave = { Trigger: BrowserTriggerView | null; Refusal: BrowserTriggerRefusal | null };

/** The key was revoked, or the account's sign-ins were ended: sign in again. */
export class SignedOutError extends Error {
	constructor(message = "The extension was signed out of TimeHex. Sign in again in its settings.") {
		super(message);
		this.name = "SignedOutError";
	}
}

/** The server could not be reached, or answered with something other than the API. */
export class ServerUnavailableError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "ServerUnavailableError";
	}
}

/** The server answered, with an error status. */
export class RequestFailedError extends Error {
	readonly status: number;

	constructor(status: number, message: string) {
		super(message);
		this.name = "RequestFailedError";
		this.status = status;
	}
}

/** The server and the extension don't fit (`version.ts`), so nothing is asked of it. */
export class VersionMismatchError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "VersionMismatchError";
	}
}

export type ApiCredentials = { server: string; apiKey: string | null };

const REQUEST_TIMEOUT_MS = 15_000;

/**
 * The TimeHex API as the extension uses it. Every request carries the
 * device's API key as the bare `Authorization` value (how the app's clients
 * send it) and no cookies, so a session in the same browser never stands in
 * for the key.
 */
export class TimeHexApi {
	readonly server: string;
	private readonly apiKey: string | null;

	constructor({ server, apiKey }: ApiCredentials) {
		this.server = server;
		this.apiKey = apiKey;
	}

	private async request<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
		const headers: Record<string, string> = { Accept: "application/json" };
		if (this.apiKey != null) headers.Authorization = this.apiKey;
		if (body !== undefined) headers["Content-Type"] = "application/json";

		let response: Response;
		try {
			response = await fetch(`${this.server}${path}`, {
				method,
				headers,
				body: body === undefined ? undefined : JSON.stringify(body),
				credentials: "omit",
				cache: "no-store",
				redirect: "error",
				signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
			});
		} catch (error) {
			throw new ServerUnavailableError(error instanceof Error && error.name === "TimeoutError"
				? "The TimeHex server took too long to answer."
				: "Couldn't reach the TimeHex server.");
		}

		if (response.status === 401) {
			const data = await response.json().catch(() => null) as { statusMessage?: string } | null;
			throw new SignedOutError(this.apiKey == null ? data?.statusMessage ?? "Sign in first." : undefined);
		}
		if (!response.ok) {
			const data = await response.json().catch(() => null) as { statusMessage?: string; message?: string } | null;
			throw new RequestFailedError(response.status, data?.statusMessage ?? data?.message ?? `The server answered ${response.status}.`);
		}

		const type = response.headers.get("content-type") ?? "";
		if (!type.includes("application/json")) {
			throw new ServerUnavailableError("That address doesn't answer like a TimeHex server.");
		}
		return await response.json() as T;
	}

	/** Whether a TimeHex server answers at this address; needs no key. */
	async health(): Promise<boolean> {
		const result = await this.request<{ Status?: string }>("GET", "/api/health").catch((error: unknown) => {
			if (error instanceof RequestFailedError && error.status === 503) return { Status: "unavailable" };
			throw error;
		});
		return result.Status === "ok";
	}

	/** Needs no key. A server from before versioning answers 404; `version.ts` reads that. */
	getVersion(): Promise<ApiVersionView> {
		return this.request("GET", "/api/version");
	}

	exchangeCode(code: string, codeVerifier: string): Promise<ActionResult<NewApiKeyView | null>> {
		return this.request("POST", "/api/auth/clienttoken", { code, codeVerifier });
	}

	deleteApiKey(id: number): Promise<ActionResult<null>> {
		return this.request("POST", "/api/user/deleteApiKey", { id });
	}

	getTimezone(): Promise<UserTimezoneView | null> {
		return this.request("GET", "/api/user/timezone");
	}

	/** The settings the extension reads. A server older than the clock setting sends no `ClockFormat`. */
	getAccountSettings(): Promise<Partial<Pick<SettingsView, "ClockFormat">> | null> {
		return this.request("GET", "/api/user/settings");
	}

	getDayBounds(date: string): Promise<DayBoundsView> {
		return this.request("GET", `/api/user/day-bounds?date=${encodeURIComponent(date)}`);
	}

	getCurrentFlow(): Promise<CurrentFlow> {
		return this.request("GET", "/api/flow/current");
	}

	getBuckets(): Promise<Bucket[]> {
		return this.request("GET", "/api/bucket/all");
	}

	getTags(): Promise<Tag[]> {
		return this.request("GET", "/api/tag/all");
	}

	getGoals(): Promise<Goal[]> {
		return this.request("GET", "/api/goal/all");
	}

	async getToday(): Promise<TodayProgress> {
		const [goals, day] = await Promise.all([
			this.request<GoalProgressView[]>("GET", "/api/goal/progress"),
			this.request<{ percentage: number }>("GET", "/api/composite/percentage"),
		]);
		// Rounded, so that a finished day whose shares add up to 99.99999999999999
		// still meets a trigger's "at least 100%".
		return { Goals: goals, Percentage: Math.round(day.percentage * 100) / 100 };
	}

	getBucketTotals(date: string): Promise<BucketTotalView[]> {
		const day = encodeURIComponent(date);
		return this.request("GET", `/api/bucket/totals?startDate=${day}&endDate=${day}`);
	}

	/**
	 * Starts a timer, ending any running one. `expectedStartTime` is the
	 * running timer's start the caller decided from (null: none running); the
	 * server refuses when the timer has changed since.
	 */
	startFlow(input: { timeBucketId: number; newTags?: number[]; description?: string; expectedStartTime?: number | null }): Promise<ActionResult<null>> {
		return this.request("POST", "/api/flow/new", input);
	}

	stopFlow(input: { expectedStartTime?: number | null } = {}): Promise<ActionResult<null>> {
		return this.request("POST", "/api/flow/stop", input);
	}

	addTagToFlow(tagId: number): Promise<ActionResult<null>> {
		return this.request("POST", "/api/flow/add-tag", { tagId });
	}

	clearFlowTags(): Promise<ActionResult<null>> {
		return this.request("POST", "/api/flow/clear-tags", {});
	}

	getTriggers(): Promise<BrowserTriggerView[]> {
		return this.request("GET", "/api/trigger/all");
	}

	createTrigger(input: { id: string; name: string; enabled: boolean; definition: TriggerDefinition }): Promise<ActionResult<BrowserTriggerSave>> {
		return this.request("POST", "/api/trigger/create", input);
	}

	editTrigger(input: { id: string; name?: string; enabled?: boolean; definition?: TriggerDefinition; expectedUpdatedAt?: number }): Promise<ActionResult<BrowserTriggerSave>> {
		return this.request("POST", "/api/trigger/edit", input);
	}

	deleteTrigger(id: string): Promise<ActionResult<null>> {
		return this.request("POST", "/api/trigger/delete", { id });
	}

	reorderTriggers(ids: string[]): Promise<ActionResult<null>> {
		return this.request("POST", "/api/trigger/reorder", { ids });
	}
}

/** A message fit to show for any failure of a call above. */
export function describeError(error: unknown): string {
	if (
		error instanceof SignedOutError
		|| error instanceof ServerUnavailableError
		|| error instanceof RequestFailedError
		|| error instanceof VersionMismatchError
	) {
		return error.message;
	}
	return "Something went wrong talking to TimeHex.";
}

/**
 * `describeError`, plus the underlying message when that hides it: for the
 * activity list, where the person is asking why something did not happen.
 */
export function describeErrorInDetail(error: unknown): string {
	const described = describeError(error);
	return error instanceof Error && error.message.length > 0 && error.message !== described
		? `${described} (${error.message})`
		: described;
}
