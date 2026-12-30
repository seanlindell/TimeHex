import { DateTime } from "luxon";
import type { Bucket } from "~~/shared/types/service/Bucket";
import type { Goal } from "~~/shared/types/service/Goal";
import type { Tag } from "~~/shared/types/service/Tag";
import type { CurrentFlowView } from "~~/shared/types/view/CurrentFlowView";
import type { GoalRangeInput } from "~~/shared/utils/catalogValidation";
import { randomHexColor } from "~~/shared/utils/color";
import { entryIntervalProblem, isFlowStartAllowed } from "~~/shared/utils/entryBounds";
import { MAX_TAGS_PER_ENTRY, parseIsoDateParam, VARCHAR_MAX_LENGTH } from "~~/shared/utils/inputValidation";
import formatHoursMinutes from "../../formatHoursMinutes";
import type { IBucketService } from "./interfaces/IBucketService";
import type { IEntryService } from "./interfaces/IEntryService";
import type { IFlowService } from "./interfaces/IFlowService";
import type { IGoalService } from "./interfaces/IGoalService";
import {
	MCP_DEFAULT_ENTRIES,
	MCP_MAX_ENTRIES,
	MCP_MAX_RANGE_DAYS,
	McpToolError,
	type AddEntryInput,
	type CatalogEdit,
	type CatalogInput,
	type GoalCreateInput,
	type GoalEditInput,
	type IMcpService,
	type McpBucket,
	type McpBucketTotals,
	type McpEntry,
	type McpEntrySearch,
	type McpGoal,
	type McpGoalProgress,
	type McpGoalTargetInput,
	type McpTag,
	type McpTimer,
	type SearchEntriesInput,
	type StartTimerInput,
} from "./interfaces/IMcpService";
import type { IReportService } from "./interfaces/IReportService";
import type { ITagService } from "./interfaces/ITagService";
import type { ITimezoneService } from "./interfaces/ITimezoneService";
import type { TimezoneTimeline } from "./timezoneTimeline";

interface McpServiceDependencies {
	bucketService: IBucketService;
	tagService: ITagService;
	goalService: IGoalService;
	flowService: IFlowService;
	entryService: IEntryService;
	reportService: IReportService;
	timezoneService: ITimezoneService;
}

type CatalogRow = { Id: number; Code: string; Name: string };

const LOCAL_DATE_TIME = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/;
const HAS_OFFSET = /(?:[zZ]|[+-]\d{2}:?\d{2})$/;

function nowSeconds(): number {
	return Math.floor(Date.now() / 1000);
}

function toMinutes(seconds: number): number {
	return Math.round(seconds / 6) / 10;
}

/** A timestamp on the account's own clock, with its offset: "2026-12-29T09:00:00-05:00". */
function localTime(timeline: TimezoneTimeline, timestamp: number): string {
	return DateTime.fromSeconds(timestamp, { zone: timeline.zoneAt(timestamp) }).toISO({ suppressMilliseconds: true })!;
}

/**
 * A time the assistant gave: either with an offset, taken as it is, or a plain
 * local time, read on the clock the account kept at that moment.
 */
function parseTime(timeline: TimezoneTimeline, value: string, label: string): number {
	const text = value.trim().replace(" ", "T");
	let time: DateTime;
	if (HAS_OFFSET.test(text) && LOCAL_DATE_TIME.test(text.replace(HAS_OFFSET, ""))) {
		time = DateTime.fromISO(text, { setZone: true });
	} else if (LOCAL_DATE_TIME.test(text)) {
		time = DateTime.fromISO(text, { zone: timeline.zoneAt(nowSeconds()) });
		if (time.isValid) time = DateTime.fromISO(text, { zone: timeline.zoneAt(Math.floor(time.toSeconds())) });
	} else {
		throw new McpToolError(`${label} must be a date and time such as 2026-01-31T09:00.`);
	}
	if (!time.isValid) throw new McpToolError(`${label} is not a real date and time.`);
	return Math.floor(time.toSeconds());
}

function describeCodes(rows: CatalogRow[]): string {
	if (rows.length === 0) return "There are none yet.";
	const shown = rows.slice(0, 50).map((row) => `${row.Code} (${row.Name})`).join(", ");
	return `The choices are: ${shown}${rows.length > 50 ? ", and more" : ""}.`;
}

/** The row a code, a name or `id:<number>` refers to. Codes win over names, and a tie is reported rather than guessed. */
function find<T extends CatalogRow>(rows: T[], reference: string, kind: "bucket" | "tag" | "goal"): T {
	const wanted = reference.trim();
	const id = /^id:(\d+)$/i.exec(wanted);
	if (id != null) {
		const row = rows.find((candidate) => candidate.Id === Number(id[1]));
		if (row != null) return row;
	}
	const folded = wanted.toLowerCase();
	const byCode = rows.filter((row) => row.Code.toLowerCase() === folded);
	const matches = byCode.length > 0 ? byCode : rows.filter((row) => row.Name.trim().toLowerCase() === folded);
	if (matches.length === 1) return matches[0]!;
	if (matches.length > 1) {
		throw new McpToolError(`More than one ${kind} matches "${wanted}". Use one of: ${matches.map((row) => `id:${row.Id} (${row.Code} ${row.Name})`).join(", ")}.`);
	}
	throw new McpToolError(`There is no ${kind} "${wanted}". ${describeCodes(rows)}`);
}

export class McpService implements IMcpService {

	constructor(private services: McpServiceDependencies) {}

	// ---- Reading ----

	async getTimer(userId: number): Promise<McpTimer> {
		const [timeline, flow, tags] = await Promise.all([
			this.services.timezoneService.getTimeline(userId),
			this.services.flowService.getCurrentFlow(userId),
			this.services.tagService.getAllTags(userId),
		]);
		return this.describeTimer(timeline, flow, tags);
	}

	private describeTimer(timeline: TimezoneTimeline, flow: CurrentFlowView, tags: Tag[]): McpTimer {
		const now = nowSeconds();
		return {
			running: flow.IsRunning,
			now: localTime(timeline, now),
			timeZone: timeline.zoneAt(now),
			timer: !flow.IsRunning || flow.StartTime == null ? null : {
				bucket: flow.TimeBucketCode,
				bucketName: flow.TimeBucketName,
				description: flow.Description || null,
				tags: tags.filter((tag) => flow.Tags.includes(tag.Id)).map((tag) => tag.Code),
				startedAt: localTime(timeline, flow.StartTime),
				duration: formatHoursMinutes(now - flow.StartTime),
			},
		};
	}

	async listBuckets(userId: number, includeDeleted = false): Promise<McpBucket[]> {
		const active = await this.services.bucketService.getActiveBuckets(userId);
		const deleted = includeDeleted ? await this.services.bucketService.getDeletedBuckets(userId) : [];
		return [
			...active.map((bucket) => this.describeCatalogRow(bucket)),
			...deleted.map((bucket) => ({ ...this.describeCatalogRow(bucket), deleted: true as const })),
		];
	}

	async listTags(userId: number): Promise<McpTag[]> {
		return (await this.services.tagService.getAllTags(userId)).map((tag) => this.describeCatalogRow(tag));
	}

	private describeCatalogRow(row: Pick<Bucket | Tag, "Id" | "Code" | "Name" | "Color">): McpTag {
		return { id: row.Id, code: row.Code, name: row.Name, color: row.Color };
	}

	async listGoals(userId: number): Promise<McpGoal[]> {
		const goals = await this.services.goalService.getActiveGoals(userId);
		const buckets = await this.allBuckets(userId);
		return await Promise.all(goals.map(async (goal) => await this.describeGoal(userId, goal, buckets)));
	}

	/** Deleted ones too: a goal can still be linked to one, and old entries are in them. */
	private async allBuckets(userId: number): Promise<Bucket[]> {
		return [
			...await this.services.bucketService.getActiveBuckets(userId),
			...await this.services.bucketService.getDeletedBuckets(userId),
		];
	}

	private async describeGoal(userId: number, goal: Goal, buckets: Bucket[]): Promise<McpGoal> {
		const [stored, ranges] = await Promise.all([
			this.services.goalService.getGoalById(goal.Id, userId),
			this.services.goalService.getGoalRanges(goal.Id, userId),
		]);
		return {
			id: goal.Id,
			code: goal.Code,
			name: goal.Name,
			color: goal.Color,
			weight: Number(goal.Weight),
			favorite: goal.Favorite,
			buckets: buckets.filter((bucket) => stored?.Buckets.includes(bucket.Id)).map((bucket) => bucket.Code),
			targets: ranges.map((range) => ({
				days: range.TimeType,
				minMinutes: range.Minimum == null ? null : toMinutes(range.Minimum),
				maxMinutes: range.Maximum == null ? null : toMinutes(range.Maximum),
			})),
		};
	}

	private checkDates(startDate: string, endDate: string): void {
		if (parseIsoDateParam(startDate) == null || parseIsoDateParam(endDate) == null) {
			throw new McpToolError("startDate and endDate must be dates such as 2026-01-31.");
		}
		if (startDate > endDate) throw new McpToolError("startDate must not be after endDate.");
		const days = DateTime.fromISO(endDate, { zone: "utc" }).diff(DateTime.fromISO(startDate, { zone: "utc" }), "days").days + 1;
		if (days > MCP_MAX_RANGE_DAYS) throw new McpToolError(`A range can cover at most ${MCP_MAX_RANGE_DAYS} days. Ask for it in parts.`);
	}

	async searchEntries(userId: number, input: SearchEntriesInput): Promise<McpEntrySearch> {
		this.checkDates(input.startDate, input.endDate);
		const timeline = await this.services.timezoneService.getTimeline(userId);
		const buckets = input.buckets?.length ? await this.allBuckets(userId) : [];
		const tags = input.tags?.length ? await this.services.tagService.getAllTags(userId) : [];

		const result = await this.services.entryService.searchEntries(userId, {
			startTime: Math.max(0, timeline.bounds(input.startDate).dayStart),
			endTime: Math.max(0, timeline.bounds(input.endDate).nextDayStart),
			minDuration: 0,
			maxDuration: null,
			bucketIds: [...new Set((input.buckets ?? []).map((bucket) => find(buckets, bucket, "bucket").Id))],
			tagIds: [...new Set((input.tags ?? []).map((tag) => find(tags, tag, "tag").Id))],
			description: input.text?.trim() || null,
			matchRule: "bucket_and_any_tags",
		});

		const limit = Math.min(MCP_MAX_ENTRIES, Math.max(1, Math.floor(input.limit ?? MCP_DEFAULT_ENTRIES)));
		const newestFirst = [...result.Query].sort((a, b) => b.StartTime - a.StartTime || b.Id - a.Id);
		return {
			timeZone: timeline.zoneAt(nowSeconds()),
			matchCount: result.EntryCount,
			totalDuration: formatHoursMinutes(result.TotalDuration),
			truncated: newestFirst.length > limit,
			entries: newestFirst.slice(0, limit).map((entry) => ({
				id: entry.Id,
				...this.describeInterval(timeline, entry.StartTime, entry.EndTime),
				bucket: entry.TimeBucketCode,
				bucketName: entry.TimeBucketName,
				description: entry.Description || null,
				tags: entry.Tags.map((tag) => tag.Code),
			})),
		};
	}

	private describeInterval(timeline: TimezoneTimeline, start: number, end: number): Pick<McpEntry, "start" | "end" | "duration" | "minutes"> {
		return {
			start: localTime(timeline, start),
			end: localTime(timeline, end),
			duration: formatHoursMinutes(end - start),
			minutes: toMinutes(end - start),
		};
	}

	async getTimeByBucket(userId: number, startDate: string, endDate: string): Promise<McpBucketTotals> {
		this.checkDates(startDate, endDate);
		const totals = await this.services.reportService.getBucketTotals(userId, startDate, endDate);
		const sum = totals.reduce((total, bucket) => total + bucket.TotalDuration, 0);
		return {
			totalDuration: formatHoursMinutes(sum),
			buckets: [...totals].sort((a, b) => b.TotalDuration - a.TotalDuration).map((bucket) => ({
				bucket: bucket.Code,
				bucketName: bucket.Name,
				duration: formatHoursMinutes(bucket.TotalDuration),
				minutes: toMinutes(bucket.TotalDuration),
				percent: sum === 0 ? 0 : Math.round((bucket.TotalDuration / sum) * 1000) / 10,
			})),
		};
	}

	async getGoalProgress(userId: number): Promise<McpGoalProgress> {
		const timeline = await this.services.timezoneService.getTimeline(userId);
		const progress = await this.services.goalService.getProgress(userId);
		return {
			date: timeline.dateAt(nowSeconds()),
			goals: progress.map((goal) => ({
				code: goal.Code,
				name: goal.Name,
				// Without limits every total passes, so the reports call the goal
				// complete; an assistant would congratulate someone on it.
				status: goal.Min == null && goal.Max == null ? "no_target_today" : goal.Status,
				logged: formatHoursMinutes(goal.Duration),
				loggedMinutes: toMinutes(goal.Duration),
				minMinutes: goal.Min == null ? null : toMinutes(goal.Min),
				maxMinutes: goal.Max == null ? null : toMinutes(goal.Max),
				...(goal.OverrideId == null ? {} : { overrideReason: goal.OverrideReason }),
			})),
		};
	}

	// ---- The timer and entries ----

	private async findTags(userId: number, references: string[] | undefined): Promise<Tag[]> {
		if (references == null || references.length === 0) return [];
		const tags = await this.services.tagService.getAllTags(userId);
		const found = [...new Set(references.map((reference) => find(tags, reference, "tag")))];
		if (found.length > MAX_TAGS_PER_ENTRY) throw new McpToolError(`At most ${MAX_TAGS_PER_ENTRY} tags fit on one entry.`);
		return found;
	}

	private checkDescription(description: string | undefined): string {
		const text = description?.trim() ?? "";
		if ([...text].length > VARCHAR_MAX_LENGTH) throw new McpToolError(`A description can be at most ${VARCHAR_MAX_LENGTH} characters.`);
		if (text.includes("\u0000")) throw new McpToolError("A description can't contain a NUL character.");
		return text;
	}

	async startTimer(userId: number, input: StartTimerInput): Promise<McpTimer & { note: string }> {
		const timeline = await this.services.timezoneService.getTimeline(userId);
		const bucket = find(await this.services.bucketService.getActiveBuckets(userId), input.bucket, "bucket");
		const tags = await this.findTags(userId, input.tags);
		const description = this.checkDescription(input.description);
		const current = await this.services.flowService.getCurrentFlow(userId);

		const startTime = input.startedAt == null ? undefined : parseTime(timeline, input.startedAt, "startedAt");
		if (startTime !== undefined) {
			if (startTime > nowSeconds()) throw new McpToolError("A timer can't start in the future.");
			if (!isFlowStartAllowed(startTime, nowSeconds())) throw new McpToolError("A timer can't start more than 31 days ago.");
			if (current.StartTime != null && startTime <= current.StartTime) {
				throw new McpToolError(`The running timer started at ${localTime(timeline, current.StartTime)}; the new one has to start after it.`);
			}
		} else if (
			// The same request twice (assistants retry) must not cut the timer in two.
			current.TimeBucketId === bucket.Id
			&& (current.Description ?? "") === description
			&& current.Tags.length === tags.length
			&& tags.every((tag) => current.Tags.includes(tag.Id))
		) {
			return { ...await this.getTimer(userId), note: "This timer was already running, so nothing changed." };
		}

		const started = await this.services.flowService.newFlow(userId, {
			timeBucketId: bucket.Id,
			description,
			startTime,
			newTags: tags.map((tag) => tag.Id),
			expectedStartTime: current.StartTime,
		});
		if (!started) throw new McpToolError("The timer changed on another device at the same moment. Check it with get_current_timer, then try again.");

		return {
			...await this.getTimer(userId),
			note: current.IsRunning
				? `The previous timer (${current.TimeBucketCode ?? "no bucket"}) was stopped and saved as an entry.`
				: "Timer started.",
		};
	}

	async stopTimer(userId: number, endedAt?: string): Promise<{ logged: Omit<McpEntry, "id"> }> {
		const timeline = await this.services.timezoneService.getTimeline(userId);
		const current = await this.services.flowService.getCurrentFlow(userId);
		if (!current.IsRunning || current.StartTime == null) throw new McpToolError("No timer is running.");

		const now = nowSeconds();
		const endTime = endedAt == null ? undefined : parseTime(timeline, endedAt, "endedAt");
		if (endTime !== undefined && endTime > now) throw new McpToolError("A timer can't be stopped in the future.");
		if (endTime !== undefined && endTime <= current.StartTime) {
			throw new McpToolError(`The timer started at ${localTime(timeline, current.StartTime)}; it has to stop after that.`);
		}

		const tags = await this.services.tagService.getAllTags(userId);
		const stopped = await this.services.flowService.stopFlow(userId, { endTime, expectedStartTime: current.StartTime });
		if (!stopped) throw new McpToolError("The timer changed on another device at the same moment. Check it with get_current_timer, then try again.");

		return {
			logged: {
				...this.describeInterval(timeline, current.StartTime, Math.max(current.StartTime, endTime ?? now)),
				bucket: current.TimeBucketCode,
				bucketName: current.TimeBucketName,
				description: current.Description || null,
				tags: tags.filter((tag) => current.Tags.includes(tag.Id)).map((tag) => tag.Code),
			},
		};
	}

	async addEntry(userId: number, input: AddEntryInput): Promise<McpEntry> {
		const timeline = await this.services.timezoneService.getTimeline(userId);
		const bucket = find(await this.services.bucketService.getActiveBuckets(userId), input.bucket, "bucket");
		const tags = await this.findTags(userId, input.tags);
		const description = this.checkDescription(input.description);
		const startTime = parseTime(timeline, input.start, "start");
		const endTime = parseTime(timeline, input.end, "end");
		const now = nowSeconds();
		const problem = entryIntervalProblem(startTime, endTime, now);
		if (problem != null) throw new McpToolError(`${problem}.`);

		const id = await this.services.entryService.createEntry(userId, {
			timeBucketId: bucket.Id,
			startTime,
			endTime,
			description,
			newTags: tags.map((tag) => tag.Id),
			// Returns the entry that is already there when a request is
			// repeated, but accepts completed time only.
			quickEntry: endTime <= now,
		});
		if (id == null) throw new McpToolError("The entry could not be saved. Its bucket or one of its tags may have just been deleted.");

		return {
			id,
			...this.describeInterval(timeline, startTime, endTime),
			bucket: bucket.Code,
			bucketName: bucket.Name,
			description: description || null,
			tags: tags.map((tag) => tag.Code),
		};
	}

	// ---- Buckets, tags and goals ----

	/**
	 * The assistant names things by code, so it may not make two alike, which
	 * the forms allow. It also keeps a repeated request from adding a copy.
	 */
	private checkCodeIsFree(rows: CatalogRow[], code: string | undefined, kind: "bucket" | "tag" | "goal", ownId?: number): void {
		if (code === undefined) return;
		const taken = rows.find((row) => row.Id !== ownId && row.Code.toLowerCase() === code.trim().toLowerCase());
		if (taken != null) throw new McpToolError(`The code ${taken.Code} already belongs to the ${kind} "${taken.Name}".`);
	}

	private checkHasChanges(changes: Record<string, unknown>): void {
		if (Object.values(changes).every((value) => value === undefined)) throw new McpToolError("Say what to change.");
	}

	async createBucket(userId: number, input: CatalogInput): Promise<McpBucket> {
		const { bucketService } = this.services;
		this.checkCodeIsFree(await bucketService.getActiveBuckets(userId), input.code, "bucket");
		const result = await bucketService.createBucket(userId, input.name, input.code, input.color ?? randomHexColor());
		if (!result.success) throw new McpToolError(result.error ?? "The bucket was not created.");
		return this.describeCatalogRow(find(await bucketService.getActiveBuckets(userId), input.code, "bucket"));
	}

	async editBucket(userId: number, reference: string, changes: CatalogEdit): Promise<McpBucket> {
		const { bucketService } = this.services;
		this.checkHasChanges(changes);
		const buckets = await bucketService.getActiveBuckets(userId);
		const bucket = find(buckets, reference, "bucket");
		this.checkCodeIsFree(buckets, changes.code, "bucket", bucket.Id);
		const result = await bucketService.updateBucket(bucket.Id, userId, changes.name, changes.code, changes.color);
		if (!result.success) throw new McpToolError(result.error ?? "The bucket was not changed.");
		return this.describeCatalogRow(find(await bucketService.getActiveBuckets(userId), `id:${bucket.Id}`, "bucket"));
	}

	async createTag(userId: number, input: CatalogInput): Promise<McpTag> {
		const { tagService } = this.services;
		this.checkCodeIsFree(await tagService.getAllTags(userId), input.code, "tag");
		const result = await tagService.createTag(userId, input.name, input.code, input.color ?? randomHexColor());
		if (!result.success) throw new McpToolError(result.error ?? "The tag was not created.");
		return this.describeCatalogRow(find(await tagService.getAllTags(userId), input.code, "tag"));
	}

	async editTag(userId: number, reference: string, changes: CatalogEdit): Promise<McpTag> {
		const { tagService } = this.services;
		this.checkHasChanges(changes);
		const tags = await tagService.getAllTags(userId);
		const tag = find(tags, reference, "tag");
		this.checkCodeIsFree(tags, changes.code, "tag", tag.Id);
		const result = await tagService.updateTag(tag.Id, userId, changes.name, changes.code, changes.color);
		if (!result.success) throw new McpToolError(result.error ?? "The tag was not changed.");
		return this.describeCatalogRow(find(await tagService.getAllTags(userId), `id:${tag.Id}`, "tag"));
	}

	private toRanges(targets: McpGoalTargetInput[]): GoalRangeInput[] {
		return targets.map((target) => ({
			TimeType: target.days,
			Minimum: target.minMinutes == null ? null : Math.round(target.minMinutes * 60),
			Maximum: target.maxMinutes == null ? null : Math.round(target.maxMinutes * 60),
		}));
	}

	private async findBucketIds(userId: number, references: string[]): Promise<number[]> {
		if (references.length === 0) throw new McpToolError("A goal needs at least one bucket.");
		const buckets = await this.services.bucketService.getActiveBuckets(userId);
		return references.map((reference) => find(buckets, reference, "bucket").Id);
	}

	async createGoal(userId: number, input: GoalCreateInput): Promise<McpGoal> {
		const { goalService } = this.services;
		this.checkCodeIsFree(await goalService.getActiveGoals(userId), input.code, "goal");
		const result = await goalService.createGoal(userId, {
			name: input.name,
			code: input.code,
			color: input.color ?? randomHexColor(),
			weight: input.weight ?? 1,
			favorite: input.favorite ?? false,
			buckets: await this.findBucketIds(userId, input.buckets),
			goalRanges: this.toRanges(input.targets),
		});
		if (!result.success) throw new McpToolError(result.error ?? "The goal was not created.");
		return await this.describeSavedGoal(userId, input.code);
	}

	async editGoal(userId: number, reference: string, changes: GoalEditInput): Promise<McpGoal> {
		const { goalService } = this.services;
		this.checkHasChanges(changes);
		const goals = await goalService.getActiveGoals(userId);
		const goal = find(goals, reference, "goal");
		this.checkCodeIsFree(goals, changes.code, "goal", goal.Id);
		const stored = await goalService.getGoalById(goal.Id, userId);
		if (stored == null) throw new McpToolError("The goal was deleted. List the goals again.");

		// An edit writes the whole goal, so what is not being changed is sent
		// back as it is stored: buckets by ID (one may since have been
		// deleted), targets in seconds rather than rounded minutes.
		const result = await goalService.updateGoal(userId, goal.Id, {
			name: changes.name ?? stored.Name,
			code: changes.code ?? stored.Code,
			color: changes.color ?? stored.Color,
			weight: changes.weight ?? stored.Weight,
			favorite: changes.favorite ?? stored.Favorite,
			buckets: changes.buckets == null ? stored.Buckets : await this.findBucketIds(userId, changes.buckets),
			goalRanges: changes.targets == null
				? await goalService.getGoalRanges(goal.Id, userId)
				: this.toRanges(changes.targets),
		});
		if (!result.success) throw new McpToolError(result.error ?? "The goal was not changed.");
		return await this.describeSavedGoal(userId, changes.code ?? stored.Code);
	}

	/** Found by code, because an edit gives the goal a new ID. */
	private async describeSavedGoal(userId: number, code: string): Promise<McpGoal> {
		const goals = await this.services.goalService.getActiveGoals(userId);
		// Codes can repeat among goals made in the forms; the newest is the one just written.
		const saved = goals
			.filter((goal) => goal.Code.toLowerCase() === code.trim().toLowerCase())
			.sort((a, b) => b.Id - a.Id)[0];
		if (saved == null) throw new McpToolError("The goal was saved, then changed or deleted elsewhere. List the goals again.");
		return await this.describeGoal(userId, saved, await this.allBuckets(userId));
	}
}
