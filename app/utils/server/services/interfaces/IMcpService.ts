import type { GoalRange } from "~~/shared/types/service/GoalRange";

/**
 * A request the assistant can put right: an unknown bucket, a time in the
 * future. The message is written for it to read and act on; any other error
 * is a fault, and is not shown.
 */
export class McpToolError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "McpToolError";
	}
}

/*
 * What the tools take and return. Unlike the REST API's models these are read
 * by a language model, so they name things by code rather than ID, give times
 * as the account's local time with its offset (never epoch seconds), and say a
 * length of time in words.
 */

export type McpBucket = { id: number; code: string; name: string; color: string; deleted?: true };
export type McpTag = { id: number; code: string; name: string; color: string };

export type McpGoalTarget = {
	days: GoalRange["TimeType"];
	minMinutes: number | null;
	maxMinutes: number | null;
};

export type McpGoal = {
	id: number;
	code: string;
	name: string;
	color: string;
	weight: number;
	favorite: boolean;
	/** Bucket codes. */
	buckets: string[];
	targets: McpGoalTarget[];
};

export type McpTimer = {
	running: boolean;
	/** The account's clock, for turning "since nine" into a time. */
	now: string;
	timeZone: string;
	timer: null | {
		bucket: string | null;
		bucketName: string | null;
		description: string | null;
		tags: string[];
		startedAt: string;
		duration: string;
	};
};

export type McpEntry = {
	id: number;
	bucket: string | null;
	bucketName: string | null;
	description: string | null;
	tags: string[];
	start: string;
	end: string;
	duration: string;
	minutes: number;
};

export type McpEntrySearch = {
	timeZone: string;
	/** Of everything that matched, also when `entries` is cut short. */
	matchCount: number;
	totalDuration: string;
	/** True when `entries` holds only the most recent of the matches. */
	truncated: boolean;
	entries: McpEntry[];
};

export type McpBucketTotals = {
	totalDuration: string;
	buckets: { bucket: string | null; bucketName: string | null; duration: string; minutes: number; percent: number }[];
};

export type McpGoalProgress = {
	date: string;
	goals: {
		code: string;
		name: string;
		status: string;
		logged: string;
		loggedMinutes: number;
		minMinutes: number | null;
		maxMinutes: number | null;
		/** Why today's target differs from the goal's own, when it does. */
		overrideReason?: string | null;
	}[];
};

export type StartTimerInput = { bucket: string; description?: string; tags?: string[]; startedAt?: string };
export type AddEntryInput = { bucket: string; start: string; end: string; description?: string; tags?: string[] };
export type SearchEntriesInput = {
	startDate: string;
	endDate: string;
	buckets?: string[];
	tags?: string[];
	text?: string;
	limit?: number;
};
export type CatalogInput = { name: string; code: string; color?: string };
export type CatalogEdit = { name?: string; code?: string; color?: string };
export type McpGoalTargetInput = { days: GoalRange["TimeType"]; minMinutes?: number | null; maxMinutes?: number | null };
export type GoalCreateInput = CatalogInput & {
	buckets: string[];
	targets: McpGoalTargetInput[];
	weight?: number;
	favorite?: boolean;
};
export type GoalEditInput = CatalogEdit & {
	buckets?: string[];
	targets?: McpGoalTargetInput[];
	weight?: number;
	favorite?: boolean;
};

/** How many entries a search returns when it is not told, and at most. */
export const MCP_DEFAULT_ENTRIES = 50;
export const MCP_MAX_ENTRIES = 200;
/** The longest range one search or report may cover. */
export const MCP_MAX_RANGE_DAYS = 366;

/**
 * What an AI assistant connected to `/mcp` can do, one method per tool
 * (`server/utils/mcpTools.ts` describes them to it). A bucket, tag or goal is
 * named by its code, its name, or `id:<number>`. Every method throws
 * `McpToolError` for a request that cannot be carried out.
 */
export interface IMcpService {
	getTimer(userId: number): Promise<McpTimer>;
	listBuckets(userId: number, includeDeleted?: boolean): Promise<McpBucket[]>;
	listTags(userId: number): Promise<McpTag[]>;
	listGoals(userId: number): Promise<McpGoal[]>;
	searchEntries(userId: number, input: SearchEntriesInput): Promise<McpEntrySearch>;
	getTimeByBucket(userId: number, startDate: string, endDate: string): Promise<McpBucketTotals>;
	getGoalProgress(userId: number): Promise<McpGoalProgress>;

	startTimer(userId: number, input: StartTimerInput): Promise<McpTimer & { note: string }>;
	stopTimer(userId: number, endedAt?: string): Promise<{ logged: Omit<McpEntry, "id"> }>;
	addEntry(userId: number, input: AddEntryInput): Promise<McpEntry>;

	createBucket(userId: number, input: CatalogInput): Promise<McpBucket>;
	editBucket(userId: number, bucket: string, changes: CatalogEdit): Promise<McpBucket>;
	createTag(userId: number, input: CatalogInput): Promise<McpTag>;
	editTag(userId: number, tag: string, changes: CatalogEdit): Promise<McpTag>;
	createGoal(userId: number, input: GoalCreateInput): Promise<McpGoal>;
	editGoal(userId: number, goal: string, changes: GoalEditInput): Promise<McpGoal>;
}
