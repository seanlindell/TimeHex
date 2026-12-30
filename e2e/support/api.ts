import type { APIRequestContext } from "@playwright/test";
import type { IActionResult } from "../../shared/types/view/interfaces/IActionResult";
import type { Bucket } from "../../shared/types/service/Bucket";
import type { Goal } from "../../shared/types/service/Goal";
import type { Tag } from "../../shared/types/service/Tag";
import type { CurrentFlowView } from "../../shared/types/view/CurrentFlowView";
import type { ClockFormat } from "../../shared/utils/clockFormat";
import { randomHexColor } from "../../shared/utils/color";
import { uniqueCode, uniqueSuffix } from "./data";

/**
 * API-assisted setup: the data a test needs but is not about, created the way
 * the public API creates it. Everything here is authenticated with the
 * worker's API key, so it never touches the browser's session.
 */
export class Api {
	constructor(private readonly request: APIRequestContext) {}

	async createBucket(options: { name?: string; code?: string } = {}): Promise<Bucket> {
		const code = options.code ?? uniqueCode("B");
		await this.post("/api/bucket/create", { name: options.name ?? `Bucket ${uniqueSuffix()}`, code, color: randomHexColor() });
		return this.findByCode(await this.get<Bucket[]>("/api/bucket/all"), code);
	}

	async createTag(options: { name?: string; code?: string } = {}): Promise<Tag> {
		const code = options.code ?? uniqueCode("T");
		await this.post("/api/tag/create", { name: options.name ?? `Tag ${uniqueSuffix()}`, code, color: randomHexColor() });
		return this.findByCode(await this.get<Tag[]>("/api/tag/all"), code);
	}

	/** A goal on `bucketIds` wanting at least `minimumSeconds` every day, or on the days of `timeType` only. */
	/** `minimumSeconds: null` makes a goal without any limits, which the API accepts and the form never sends. */
	async createGoal(options: { bucketIds: number[]; minimumSeconds: number | null; name?: string; code?: string; timeType?: "all_days" | "weekdays" | "monday" }): Promise<Goal> {
		const code = options.code ?? uniqueCode("G");
		await this.post("/api/goal/create", {
			name: options.name ?? `Goal ${uniqueSuffix()}`,
			code,
			color: randomHexColor(),
			weight: 1,
			favorite: false,
			buckets: options.bucketIds,
			goalRanges: options.minimumSeconds === null ? [] : [{ Minimum: options.minimumSeconds, Maximum: null, TimeType: options.timeType ?? "all_days" }],
		});
		return this.findByCode(await this.get<Goal[]>("/api/goal/all"), code);
	}

	/** Deletes a goal, so the worker's later tests do not see it. */
	async deleteGoal(goalId: number): Promise<void> {
		await this.post<null>("/api/goal/delete", { id: goalId });
	}

	/** An entry between two epoch-second timestamps; returns its id. */
	async createEntry(options: { bucketId: number; startTime: number; endTime: number; description?: string; tagIds?: number[] }): Promise<number> {
		return await this.post<number>("/api/entry/create", {
			timeBucketId: options.bucketId,
			startTime: options.startTime,
			endTime: options.endTime,
			description: options.description ?? "",
			newTags: options.tagIds ?? [],
		});
	}

	/** Starts a timer on `bucketId` at an epoch-second `startTime` in the past, banking any timer already running. */
	async startFlow(options: { bucketId: number; startTime: number; description?: string; tagIds?: number[] }): Promise<void> {
		await this.post<null>("/api/flow/new", {
			timeBucketId: options.bucketId,
			startTime: options.startTime,
			description: options.description ?? "",
			newTags: options.tagIds ?? [],
		});
	}

	/**
	 * Stops the running timer without banking the hours it showed, so a test
	 * that only needed a timer on screen leaves no long entry behind for the
	 * worker's later tests. The timer is first moved to start now; stopping it
	 * then banks a second at most (`FlowService.bankFlowAsEntry`).
	 */
	async discardFlow(bucketId: number): Promise<void> {
		await this.post<null>("/api/flow/replace", { timeBucketId: bucketId, startTime: Math.floor(Date.now() / 1000) });
		await this.post<null>("/api/flow/stop", {});
	}

	/** Edits an entry as a client that sends no expected values would (the iOS app as shipped). */
	async editEntry(fields: { id: number; description?: string; timeBucketId?: number; newTags?: number[] }): Promise<void> {
		await this.post<null>("/api/entry/edit", fields);
	}

	/** Archives (soft-deletes) a bucket. */
	async deleteBucket(bucketId: number): Promise<void> {
		await this.post<null>("/api/bucket/delete", { id: bucketId });
	}

	/** Stops the running timer, banking it as an entry. */
	async stopFlow(): Promise<void> {
		await this.post<null>("/api/flow/stop", {});
	}

	async currentFlow(): Promise<CurrentFlowView> {
		return await this.get<CurrentFlowView>("/api/flow/current");
	}

	async apiKeyNames(): Promise<string[]> {
		return (await this.get<{ Name: string }[]>("/api/user/apikeys")).map((key) => key.Name);
	}

	/** The dashboard's widgets in order, in the shape `setWidgets` takes back. */
	async getWidgets(): Promise<{ widgetType: string; config: unknown }[]> {
		const widgets = await this.get<{ WidgetType: string; Config: unknown }[]>("/api/dashboard/widgets");
		return widgets.map((widget) => ({ widgetType: widget.WidgetType, config: widget.Config }));
	}

	/** Replaces the dashboard's widgets with `widgets`, in that order. */
	async setWidgets(widgets: { widgetType: string; config?: unknown }[]): Promise<void> {
		await this.post<null>("/api/dashboard/widgets", { widgets });
	}

	/** Sets the account's clock. The account is shared by the worker's tests, so put `automatic` back. */
	async setClockFormat(clockFormat: ClockFormat): Promise<void> {
		await this.post("/api/user/settings", { partial: true, clockFormat });
	}

	private async get<T>(path: string): Promise<T> {
		const response = await this.request.get(path);
		if (!response.ok()) {
			throw new Error(`GET ${path} failed with ${response.status()}: ${await response.text()}`);
		}
		return (await response.json()) as T;
	}

	/** POSTs return 200 with `Success: false` on a rejection, so the body is the thing to check. */
	private async post<T>(path: string, data: unknown): Promise<T> {
		const response = await this.request.post(path, { data });
		if (!response.ok()) {
			throw new Error(`POST ${path} failed with ${response.status()}: ${await response.text()}`);
		}
		const result = (await response.json()) as IActionResult<T>;
		if (!result.Success) {
			throw new Error(`POST ${path} was rejected: ${result.Message}`);
		}
		return result.ResponseObject;
	}

	private findByCode<T extends { Code: string }>(items: T[], code: string): T {
		const item = items.find((candidate) => candidate.Code === code);
		if (item == null) {
			throw new Error(`Created an item with code ${code} but the list does not contain it.`);
		}
		return item;
	}
}
