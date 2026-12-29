import { beforeEach, describe, expect, it, vi } from "vitest";
import { DateTime } from "luxon";

// Endpoint unit tests for issue #282: every route refuses malformed bodies,
// out-of-range / non-integer IDs, invalid dates, fractional timestamps, bad
// `newTags`, oversized / NUL-byte / non-string text fields, and invalid
// `deviceName` before touching services or writing data.

const authorizeRequest = vi.fn();
const authorizeRequestDetailed = vi.fn();
const assertAccountActive = vi.fn();
const requireUserSession = vi.fn();
const readBody = vi.fn();
const getQuery = vi.fn();
const areSignupsOpen = vi.fn();
const verifyTurnstileIfConfigured = vi.fn();
const isTurnstileConfigured = vi.fn();
const signupsEnabledByConfig = vi.fn();
const isEmailDeliveryConfigured = vi.fn();
const isAppleWebOAuthConfigured = vi.fn();
const hashPassword = vi.fn();
const verifyPassword = vi.fn();
const replaceUserSession = vi.fn();
const setUserSession = vi.fn();
const clearUserSession = vi.fn();
const getClientIp = vi.fn();

vi.mock("~/utils/authorizeRequest", () => ({
	default: authorizeRequest,
	authorizeRequestDetailed,
	assertAccountActive,
	sessionVersionOf: () => 0,
}));
vi.stubGlobal("defineEventHandler", (handler: unknown) => handler);
vi.stubGlobal("defineRouteMeta", () => undefined);
vi.stubGlobal("readBody", readBody);
vi.stubGlobal("getQuery", getQuery);
vi.stubGlobal("requireUserSession", requireUserSession);
vi.stubGlobal("areSignupsOpen", areSignupsOpen);
vi.stubGlobal("verifyTurnstileIfConfigured", verifyTurnstileIfConfigured);
vi.stubGlobal("isTurnstileConfigured", isTurnstileConfigured);
vi.stubGlobal("signupsEnabledByConfig", signupsEnabledByConfig);
vi.stubGlobal("isEmailDeliveryConfigured", isEmailDeliveryConfigured);
vi.stubGlobal("isAppleWebOAuthConfigured", isAppleWebOAuthConfigured);
vi.stubGlobal("hashPassword", hashPassword);
vi.stubGlobal("verifyPassword", verifyPassword);
vi.stubGlobal("replaceUserSession", replaceUserSession);
vi.stubGlobal("setUserSession", setUserSession);
vi.stubGlobal("clearUserSession", clearUserSession);
vi.stubGlobal("getClientIp", getClientIp);

type Handler = (event: unknown) => Promise<unknown>;
type ActionReply = { Success: boolean; Message: string; ResponseObject: unknown };

const routes = {
	// GET path-ID routes
	bucketGet: (await import("~~/server/api/bucket/[id].get")).default as unknown as Handler,
	bucketDeleteImpact: (await import("~~/server/api/bucket/deleteimpact/[id].get")).default as unknown as Handler,
	entryGet: (await import("~~/server/api/entry/[id].get")).default as unknown as Handler,
	tagGet: (await import("~~/server/api/tag/[id].get")).default as unknown as Handler,
	goalGet: (await import("~~/server/api/goal/[id].get")).default as unknown as Handler,
	goalRangesGet: (await import("~~/server/api/goal/ranges/[id].get")).default as unknown as Handler,
	goalOverrideGet: (await import("~~/server/api/goaloverride/[id].get")).default as unknown as Handler,

	// GET date / query routes
	compositeDay: (await import("~~/server/api/composite/day")).default as unknown as Handler,
	recordDay: (await import("~~/server/api/record/[day].get")).default as unknown as Handler,
	recordDays: (await import("~~/server/api/record/days.get")).default as unknown as Handler,
	bucketTotals: (await import("~~/server/api/bucket/totals.get")).default as unknown as Handler,
	entryHeatmap: (await import("~~/server/api/entry/heatmap.get")).default as unknown as Handler,
	entrySummary: (await import("~~/server/api/entry/summary.get")).default as unknown as Handler,
	goalOverrideGoals: (await import("~~/server/api/goaloverride/goals.get")).default as unknown as Handler,

	// POST routes
	bucketCreate: (await import("~~/server/api/bucket/create.post")).default as unknown as Handler,
	bucketEdit: (await import("~~/server/api/bucket/edit.post")).default as unknown as Handler,
	bucketDelete: (await import("~~/server/api/bucket/delete.post")).default as unknown as Handler,
	bucketRestore: (await import("~~/server/api/bucket/restore.post")).default as unknown as Handler,
	bucketPermanentDelete: (await import("~~/server/api/bucket/permanentdelete.post")).default as unknown as Handler,
	tagCreate: (await import("~~/server/api/tag/create.post")).default as unknown as Handler,
	tagEdit: (await import("~~/server/api/tag/edit.post")).default as unknown as Handler,
	tagDelete: (await import("~~/server/api/tag/delete.post")).default as unknown as Handler,
	goalCreate: (await import("~~/server/api/goal/create.post")).default as unknown as Handler,
	goalEdit: (await import("~~/server/api/goal/edit.post")).default as unknown as Handler,
	goalDelete: (await import("~~/server/api/goal/delete.post")).default as unknown as Handler,
	goalOverrideCreate: (await import("~~/server/api/goaloverride/create.post")).default as unknown as Handler,
	goalOverrideEdit: (await import("~~/server/api/goaloverride/edit.post")).default as unknown as Handler,
	goalOverrideDelete: (await import("~~/server/api/goaloverride/delete.post")).default as unknown as Handler,
	entryCreate: (await import("~~/server/api/entry/create.post")).default as unknown as Handler,
	entryEdit: (await import("~~/server/api/entry/edit.post")).default as unknown as Handler,
	entryDelete: (await import("~~/server/api/entry/delete.post")).default as unknown as Handler,
	entrySplit: (await import("~~/server/api/entry/split.post")).default as unknown as Handler,
	flowNew: (await import("~~/server/api/flow/new.post")).default as unknown as Handler,
	flowReplace: (await import("~~/server/api/flow/replace.post")).default as unknown as Handler,
	flowSplit: (await import("~~/server/api/flow/split.post")).default as unknown as Handler,
	flowStop: (await import("~~/server/api/flow/stop.post")).default as unknown as Handler,
	flowAddTag: (await import("~~/server/api/flow/add-tag.post")).default as unknown as Handler,
	dashboardWidgets: (await import("~~/server/api/dashboard/widgets.post")).default as unknown as Handler,
	userSettings: (await import("~~/server/api/user/settings.post")).default as unknown as Handler,
	userTimezone: (await import("~~/server/api/user/timezone.post")).default as unknown as Handler,
	userDeleteApiKey: (await import("~~/server/api/user/deleteApiKey.post")).default as unknown as Handler,
	userNewApiKey: (await import("~~/server/api/user/newApiKey.post")).default as unknown as Handler,
	userDeleteAccount: (await import("~~/server/api/user/deleteAccount.post")).default as unknown as Handler,
	userChangePassword: (await import("~~/server/api/user/changePassword.post")).default as unknown as Handler,
	authLogin: (await import("~~/server/api/auth/login.post")).default as unknown as Handler,
	authSignup: (await import("~~/server/api/auth/signup.post")).default as unknown as Handler,
	authToken: (await import("~~/server/api/auth/token.post")).default as unknown as Handler,
	authApple: (await import("~~/server/api/auth/apple.post")).default as unknown as Handler,
	emailForgotPassword: (await import("~~/server/api/email/forgotPassword.post")).default as unknown as Handler,
	emailCompleteResetPassword: (await import("~~/server/api/email/completeResetPassword.post")).default as unknown as Handler,
};

const NOW_S = Math.floor(Date.now() / 1000);
const BAD_PATH_IDS = ["0", "-1", "1.5", "Infinity", "NaN", "abc", "2147483648", "3000000000", ""];
const BAD_BODY_IDS: unknown[] = [undefined, null, 0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2_147_483_648, 3_000_000_000, "1", "abc", {}, []];
const MALFORMED_BODIES: unknown[] = [undefined, null, [], "not-an-object", 42, true];

describe("Endpoint input validation (#282)", () => {
	const bucketService = {
		getBucketById: vi.fn(),
		getDeleteImpact: vi.fn(),
		createBucket: vi.fn(),
		updateBucket: vi.fn(),
		deleteBucket: vi.fn(),
		restoreBucket: vi.fn(),
		permanentlyDeleteBucket: vi.fn(),
	};
	const tagService = {
		getTagById: vi.fn(),
		createTag: vi.fn(),
		updateTag: vi.fn(),
		deleteTag: vi.fn(),
	};
	const goalService = {
		getGoalById: vi.fn(),
		getGoalRanges: vi.fn(),
		createGoal: vi.fn(),
		updateGoal: vi.fn(),
		deleteGoal: vi.fn(),
	};
	const goalOverrideService = {
		getOverrideById: vi.fn(),
		getGoalsScoringDate: vi.fn(),
		createOverride: vi.fn(),
		updateOverride: vi.fn(),
		deleteOverride: vi.fn(),
	};
	const entryService = {
		getEntryViewModelById: vi.fn(),
		getSummaryEntries: vi.fn(),
		createEntry: vi.fn(),
		editEntry: vi.fn(),
		deleteEntryById: vi.fn(),
		splitEntry: vi.fn(),
	};
	const flowService = {
		newFlow: vi.fn(),
		replaceFlow: vi.fn(),
		splitFlow: vi.fn(),
		stopFlow: vi.fn(),
		addTagToCurrentFlow: vi.fn(),
	};
	const compositeService = { getDayComposite: vi.fn() };
	const dayRecordService = { getDayRecord: vi.fn(), getDayRecordsForRange: vi.fn() };
	const reportService = { getBucketTotals: vi.fn(), getHourlyHeatmap: vi.fn() };
	const dashboardWidgetService = { saveDashboardWidgets: vi.fn() };
	const settingsService = { isEmailChange: vi.fn(), updateUserSettings: vi.fn(), updateTimezoneByName: vi.fn() };
	const apiKeyService = { createApiKey: vi.fn(), deleteApiKey: vi.fn() };
	const userService = {
		getUserByEmail: vi.fn(),
		getUserById: vi.fn(),
		createUser: vi.fn(),
		changePassword: vi.fn(),
		deleteAccount: vi.fn(),
		findOrCreateAppleUser: vi.fn(),
		tryLinkAppleAccount: vi.fn(),
	};
	const appleAuthService = { verifyIdentityToken: vi.fn() };
	const emailService = { sendVerificationEmail: vi.fn(), verifyAccountDeletionToken: vi.fn() };
	const passwordResetService = { sendPasswordResetEmail: vi.fn(), completePasswordReset: vi.fn() };
	const rateLimitService = { consume: vi.fn() };

	const services: Record<string, unknown> = {
		bucketService,
		tagService,
		goalService,
		goalOverrideService,
		entryService,
		flowService,
		compositeService,
		dayRecordService,
		reportService,
		dashboardWidgetService,
		settingsService,
		apiKeyService,
		userService,
		appleAuthService,
		emailService,
		passwordResetService,
		rateLimitService,
	};

	const makeEvent = (params?: Record<string, string>) => ({
		method: "POST",
		headers: new Headers(),
		context: {
			params,
			container: { resolve: (name: string) => services[name] },
		},
	});

	beforeEach(() => {
		vi.clearAllMocks();
		authorizeRequest.mockResolvedValue({ id: 7, username: "alice", email: "alice@example.com", emailVerified: true });
		authorizeRequestDetailed.mockResolvedValue({
			user: { id: 7, username: "alice", email: "alice@example.com", emailVerified: true },
			via: "session",
			apiKeyId: null,
			signedInAt: Date.now(),
			sessionMaxAge: null,
			sessionVersion: 0,
		});
		assertAccountActive.mockResolvedValue(undefined);
		requireUserSession.mockResolvedValue({
			user: { id: 7, username: "alice", email: "alice@example.com", emailVerified: true },
			sessionVersion: 0,
		});
		areSignupsOpen.mockResolvedValue(true);
		verifyTurnstileIfConfigured.mockResolvedValue(true);
		isTurnstileConfigured.mockReturnValue(false);
		signupsEnabledByConfig.mockReturnValue(true);
		isEmailDeliveryConfigured.mockReturnValue(false);
		isAppleWebOAuthConfigured.mockReturnValue(false);
		hashPassword.mockResolvedValue("hashed-pw");
		verifyPassword.mockResolvedValue(false);
		getClientIp.mockReturnValue("127.0.0.1");
		rateLimitService.consume.mockResolvedValue({ Allowed: true, RetryAfterSeconds: 0 });
		userService.getUserById.mockResolvedValue({ Id: 7, Password: "stored-hash" });
		userService.getUserByEmail.mockResolvedValue(null);
	});

	describe("API-4: empty, null, array, and primitive POST bodies never throw TypeError", () => {
		const postRoutesReturningFalse: [string, Handler][] = [
			["POST /api/bucket/create", routes.bucketCreate],
			["POST /api/bucket/edit", routes.bucketEdit],
			["POST /api/bucket/delete", routes.bucketDelete],
			["POST /api/bucket/restore", routes.bucketRestore],
			["POST /api/bucket/permanentdelete", routes.bucketPermanentDelete],
			["POST /api/tag/create", routes.tagCreate],
			["POST /api/tag/edit", routes.tagEdit],
			["POST /api/tag/delete", routes.tagDelete],
			["POST /api/goal/create", routes.goalCreate],
			["POST /api/goal/edit", routes.goalEdit],
			["POST /api/goal/delete", routes.goalDelete],
			["POST /api/goaloverride/create", routes.goalOverrideCreate],
			["POST /api/goaloverride/edit", routes.goalOverrideEdit],
			["POST /api/goaloverride/delete", routes.goalOverrideDelete],
			["POST /api/entry/create", routes.entryCreate],
			["POST /api/entry/edit", routes.entryEdit],
			["POST /api/entry/split", routes.entrySplit],
			["POST /api/flow/new", routes.flowNew],
			["POST /api/flow/replace", routes.flowReplace],
			["POST /api/flow/split", routes.flowSplit],
			["POST /api/flow/add-tag", routes.flowAddTag],
			["POST /api/dashboard/widgets", routes.dashboardWidgets],
			["POST /api/user/settings", routes.userSettings],
			["POST /api/user/timezone", routes.userTimezone],
			["POST /api/user/deleteApiKey", routes.userDeleteApiKey],
			["POST /api/user/newApiKey", routes.userNewApiKey],
			["POST /api/user/deleteAccount", routes.userDeleteAccount],
			["POST /api/user/changePassword", routes.userChangePassword],
			["POST /api/auth/login", routes.authLogin],
			["POST /api/auth/signup", routes.authSignup],
			["POST /api/auth/token", routes.authToken],
			["POST /api/auth/apple", routes.authApple],
			["POST /api/email/forgotPassword", routes.emailForgotPassword],
			["POST /api/email/completeResetPassword", routes.emailCompleteResetPassword],
		];

		it.each(postRoutesReturningFalse)("%s refuses malformed bodies cleanly", async (_label, handler) => {
			for (const badBody of MALFORMED_BODIES) {
				readBody.mockResolvedValue(badBody);
				const res = await handler(makeEvent()) as ActionReply;
				expect(res.Success).toBe(false);
			}
		});

		it("POST /api/entry/delete returns null on malformed bodies without calling entryService", async () => {
			for (const badBody of MALFORMED_BODIES) {
				readBody.mockResolvedValue(badBody);
				expect(await routes.entryDelete(makeEvent())).toBeNull();
			}
			expect(entryService.deleteEntryById).not.toHaveBeenCalled();
		});

		it("POST /api/flow/stop accepts an absent body (undefined) and refuses non-object JSON bodies", async () => {
			flowService.stopFlow.mockResolvedValue(true);
			readBody.mockResolvedValue(undefined);
			expect((await routes.flowStop(makeEvent()) as ActionReply).Success).toBe(true);
			expect(flowService.stopFlow).toHaveBeenCalledWith(7, { expectedStartTime: undefined, endTime: undefined }, { apiKeyId: null });

			flowService.stopFlow.mockClear();
			for (const badBody of [null, [], "bad", 42, true]) {
				readBody.mockResolvedValue(badBody);
				expect((await routes.flowStop(makeEvent()) as ActionReply).Success).toBe(false);
			}
			expect(flowService.stopFlow).not.toHaveBeenCalled();
		});
	});

	describe("API-5: path and body IDs enforce positive int32 bounds", () => {
		it.each([
			["GET /api/bucket/[id]", routes.bucketGet, () => bucketService.getBucketById, null],
			["GET /api/bucket/deleteimpact/[id]", routes.bucketDeleteImpact, () => bucketService.getDeleteImpact, null],
			["GET /api/entry/[id]", routes.entryGet, () => entryService.getEntryViewModelById, null],
			["GET /api/tag/[id]", routes.tagGet, () => tagService.getTagById, null],
			["GET /api/goal/[id]", routes.goalGet, () => goalService.getGoalById, null],
			["GET /api/goal/ranges/[id]", routes.goalRangesGet, () => goalService.getGoalRanges, []],
			["GET /api/goaloverride/[id]", routes.goalOverrideGet, () => goalOverrideService.getOverrideById, null],
		])("%s rejects invalid path IDs before calling the service and forwards valid ones", async (_label, handler, getMock, fallback) => {
			for (const badId of BAD_PATH_IDS) {
				expect(await handler(makeEvent({ id: badId }))).toEqual(fallback);
			}
			expect(getMock()).not.toHaveBeenCalled();

			getMock().mockResolvedValue({ ok: true });
			expect(await handler(makeEvent({ id: "42" }))).toEqual({ ok: true });
			expect(getMock()).toHaveBeenCalledWith(42, 7);
		});

		it.each([
			["POST /api/bucket/edit", routes.bucketEdit, () => bucketService.updateBucket, { name: "Work", code: "WRK", color: "#4f46e5" }],
			["POST /api/bucket/delete", routes.bucketDelete, () => bucketService.deleteBucket, {}],
			["POST /api/bucket/restore", routes.bucketRestore, () => bucketService.restoreBucket, {}],
			["POST /api/bucket/permanentdelete", routes.bucketPermanentDelete, () => bucketService.permanentlyDeleteBucket, {}],
			["POST /api/tag/edit", routes.tagEdit, () => tagService.updateTag, { name: "Deep", code: "DEP", color: "#4f46e5" }],
			["POST /api/tag/delete", routes.tagDelete, () => tagService.deleteTag, {}],
			["POST /api/entry/edit", routes.entryEdit, () => entryService.editEntry, { description: "x" }],
			["POST /api/entry/split", routes.entrySplit, () => entryService.splitEntry, { splitTimestamp: NOW_S - 60 }],
			["POST /api/goal/edit", routes.goalEdit, () => goalService.updateGoal, { name: "G", code: "GOL", color: "#4f46e5", weight: 1, favorite: false, buckets: [1], goalRanges: [] }],
			["POST /api/goal/delete", routes.goalDelete, () => goalService.deleteGoal, {}],
			["POST /api/goaloverride/edit", routes.goalOverrideEdit, () => goalOverrideService.updateOverride, { timeGoalId: 1, date: "2026-11-30", minimum: 60, maximum: 120, reason: "Sick" }],
			["POST /api/goaloverride/delete", routes.goalOverrideDelete, () => goalOverrideService.deleteOverride, {}],
			["POST /api/user/deleteApiKey", routes.userDeleteApiKey, () => apiKeyService.deleteApiKey, {}],
		])("%s rejects invalid body IDs before calling the service", async (_label, handler, getMock, extra) => {
			for (const badId of BAD_BODY_IDS) {
				readBody.mockResolvedValue({ ...extra, id: badId });
				const res = await handler(makeEvent()) as ActionReply;
				expect(res.Success).toBe(false);
			}
			expect(getMock()).not.toHaveBeenCalled();
		});

		it("POST /api/entry/delete rejects invalid body IDs with null before calling entryService", async () => {
			for (const badId of BAD_BODY_IDS) {
				readBody.mockResolvedValue({ id: badId });
				expect(await routes.entryDelete(makeEvent())).toBeNull();
			}
			expect(entryService.deleteEntryById).not.toHaveBeenCalled();
		});

		it("rejects invalid foreign-key IDs across entry, flow, and goaloverride writes", async () => {
			for (const badId of BAD_BODY_IDS) {
				readBody.mockResolvedValue({ timeBucketId: badId, startTime: NOW_S - 600, endTime: NOW_S - 60, newTags: [] });
				expect((await routes.entryCreate(makeEvent()) as ActionReply).Success).toBe(false);

				readBody.mockResolvedValue({ id: 1, splitTimestamp: NOW_S - 60, firstTimeBucketId: badId });
				if (badId != null) expect((await routes.entrySplit(makeEvent()) as ActionReply).Success).toBe(false);

				readBody.mockResolvedValue({ id: 1, splitTimestamp: NOW_S - 60, secondTimeBucketId: badId });
				if (badId != null) expect((await routes.entrySplit(makeEvent()) as ActionReply).Success).toBe(false);

				readBody.mockResolvedValue({ timeBucketId: badId });
				expect((await routes.flowNew(makeEvent()) as ActionReply).Success).toBe(false);
				expect((await routes.flowReplace(makeEvent()) as ActionReply).Success).toBe(false);

				readBody.mockResolvedValue({ timeBucketId: badId, splitTimeAgo: 60 });
				if (badId != null) expect((await routes.flowSplit(makeEvent()) as ActionReply).Success).toBe(false);

				readBody.mockResolvedValue({ tagId: badId });
				expect((await routes.flowAddTag(makeEvent()) as ActionReply).Success).toBe(false);

				readBody.mockResolvedValue({ timeGoalId: badId, date: "2026-11-30", minimum: 60, maximum: 120, reason: "Off" });
				expect((await routes.goalOverrideCreate(makeEvent()) as ActionReply).Success).toBe(false);
			}
			expect(entryService.createEntry).not.toHaveBeenCalled();
			expect(entryService.splitEntry).not.toHaveBeenCalled();
			expect(flowService.newFlow).not.toHaveBeenCalled();
			expect(flowService.replaceFlow).not.toHaveBeenCalled();
			expect(flowService.splitFlow).not.toHaveBeenCalled();
			expect(flowService.addTagToCurrentFlow).not.toHaveBeenCalled();
			expect(goalOverrideService.createOverride).not.toHaveBeenCalled();
		});
	});

	describe("API-6 & ACC-6: signup, token, apple, and newApiKey validate deviceName, username, and password before writing", () => {
		it.each([
			["over-long deviceName", "d".repeat(256)],
			["NUL-byte deviceName", "phone\u0000x"],
			["whitespace-only deviceName", "   "],
			["non-string deviceName", 12345],
		])("POST /api/auth/signup refuses %s before hashing or creating the user", async (_label, deviceName) => {
			readBody.mockResolvedValue({
				username: "carol",
				email: "carol@example.com",
				password: "Password123!",
				retypePassword: "Password123!",
				deviceName,
			});

			const result = await routes.authSignup(makeEvent()) as ActionReply;

			expect(result.Success).toBe(false);
			expect(hashPassword).not.toHaveBeenCalled();
			expect(userService.createUser).not.toHaveBeenCalled();
			expect(apiKeyService.createApiKey).not.toHaveBeenCalled();
		});

		it.each([
			["over-long username", "u".repeat(256)],
			["NUL-byte username", "carol\u0000"],
			["whitespace-only username", "   "],
			["non-string username", { bad: true }],
		])("POST /api/auth/signup refuses %s before creating the user", async (_label, username) => {
			readBody.mockResolvedValue({
				username,
				email: "carol@example.com",
				password: "Password123!",
				retypePassword: "Password123!",
				deviceName: "iPhone",
			});

			const result = await routes.authSignup(makeEvent()) as ActionReply;

			expect(result.Success).toBe(false);
			expect(userService.createUser).not.toHaveBeenCalled();
		});

		it("POST /api/auth/signup refuses non-string passwords before calling hashPassword", async () => {
			readBody.mockResolvedValue({
				username: "carol",
				email: "carol@example.com",
				password: 12345,
				retypePassword: 12345,
				deviceName: "iPhone",
			});

			const result = await routes.authSignup(makeEvent()) as ActionReply;

			expect(result.Success).toBe(false);
			expect(hashPassword).not.toHaveBeenCalled();
			expect(userService.createUser).not.toHaveBeenCalled();
		});

		it("POST /api/auth/token refuses invalid deviceName before looking up the user", async () => {
			for (const deviceName of ["d".repeat(256), "a\u0000b", "   ", 123, {}]) {
				readBody.mockResolvedValue({ email: "carol@example.com", password: "Password123!", deviceName });
				const result = await routes.authToken(makeEvent()) as ActionReply;
				expect(result.Success).toBe(false);
			}
			expect(userService.getUserByEmail).not.toHaveBeenCalled();
			expect(apiKeyService.createApiKey).not.toHaveBeenCalled();
		});

		it("POST /api/auth/apple refuses non-string identityToken and invalid deviceName before verifying or creating a user", async () => {
			readBody.mockResolvedValue({ identityToken: { bad: true }, nonce: "raw-nonce" });
			expect((await routes.authApple(makeEvent()) as ActionReply).Success).toBe(false);

			for (const deviceName of ["d".repeat(256), "a\u0000b", "   ", 123]) {
				readBody.mockResolvedValue({ identityToken: "valid-token", nonce: "raw-nonce", deviceName });
				expect((await routes.authApple(makeEvent()) as ActionReply).Success).toBe(false);
			}
			expect(appleAuthService.verifyIdentityToken).not.toHaveBeenCalled();
			expect(userService.findOrCreateAppleUser).not.toHaveBeenCalled();
		});

		it("POST /api/user/newApiKey refuses invalid name or permission before calling apiKeyService", async () => {
			for (const payload of [
				{ name: 123, permission: "read_only" },
				{ name: "   ", permission: "read_only" },
				{ name: "k".repeat(256), permission: "read_only" },
				{ name: "bad\u0000name", permission: "read_only" },
				{ name: "Valid", permission: "admin" },
			]) {
				readBody.mockResolvedValue(payload);
				expect((await routes.userNewApiKey(makeEvent()) as ActionReply).Success).toBe(false);
			}
			expect(apiKeyService.createApiKey).not.toHaveBeenCalled();
		});
	});

	describe("API-8: goaloverride/create and edit refuse coerced or out-of-range fields", () => {
		it.each([
			["empty string bounds and object reason", { timeGoalId: 1, date: "2026-11-30", minimum: "", maximum: "", reason: { bad: true } }],
			["NaN minimum", { timeGoalId: 1, date: "2026-11-30", minimum: Number.NaN, maximum: 120, reason: "Off" }],
			["fractional maximum", { timeGoalId: 1, date: "2026-11-30", minimum: 60, maximum: 120.5, reason: "Off" }],
			["negative minimum", { timeGoalId: 1, date: "2026-11-30", minimum: -1, maximum: 120, reason: "Off" }],
			["inverted bounds", { timeGoalId: 1, date: "2026-11-30", minimum: 200, maximum: 100, reason: "Off" }],
			["partial ISO date", { timeGoalId: 1, date: "2026", minimum: 60, maximum: 120, reason: "Off" }],
			["year-zero ISO date", { timeGoalId: 1, date: "0000-01-01", minimum: 60, maximum: 120, reason: "Off" }],
			["week ISO date", { timeGoalId: 1, date: "2026-W01-1", minimum: 60, maximum: 120, reason: "Off" }],
			["over-long reason", { timeGoalId: 1, date: "2026-11-30", minimum: 60, maximum: 120, reason: "r".repeat(256) }],
			["NUL-byte reason", { timeGoalId: 1, date: "2026-11-30", minimum: 60, maximum: 120, reason: "sick\u0000day" }],
			["blank reason", { timeGoalId: 1, date: "2026-11-30", minimum: 60, maximum: 120, reason: "   " }],
		])("refuses %s on create and edit before calling goalOverrideService", async (_label, payload) => {
			readBody.mockResolvedValue(payload);
			const created = await routes.goalOverrideCreate(makeEvent()) as ActionReply;
			expect(created.Success).toBe(false);
			expect(typeof created.ResponseObject).toBe("string");

			readBody.mockResolvedValue({ id: 5, ...payload });
			const edited = await routes.goalOverrideEdit(makeEvent()) as ActionReply;
			expect(edited.Success).toBe(false);
			expect(typeof edited.ResponseObject).toBe("string");

			expect(goalOverrideService.createOverride).not.toHaveBeenCalled();
			expect(goalOverrideService.updateOverride).not.toHaveBeenCalled();
		});

		it("refuses above-ceiling bounds on create immediately and delegates edit ceiling to GoalOverrideService for legacy rows", async () => {
			readBody.mockResolvedValue({ timeGoalId: 1, date: "2026-11-30", minimum: 0, maximum: 604_801, reason: "Off" });
			expect((await routes.goalOverrideCreate(makeEvent()) as ActionReply).Success).toBe(false);
			expect(goalOverrideService.createOverride).not.toHaveBeenCalled();

			goalOverrideService.updateOverride.mockResolvedValue({ success: true, error: null });
			readBody.mockResolvedValue({ id: 5, timeGoalId: 1, date: "2026-11-30", minimum: 0, maximum: 604_801, reason: "Keep legacy" });
			expect((await routes.goalOverrideEdit(makeEvent()) as ActionReply).Success).toBe(true);
			expect(goalOverrideService.updateOverride).toHaveBeenCalledOnce();
		});
	});

	describe("API-10 & USE-6: date and summary query endpoints refuse invalid dates and numbers", () => {
		it("GET /api/composite/day returns null for invalid, year-zero, or repeated dates without calling compositeService", async () => {
			for (const date of [undefined, "", "not-a-date", "0000-01-01", "2026-13-45", "2026", ["2026-11-30", "2026-11-29"]]) {
				getQuery.mockReturnValue({ date });
				expect(await routes.compositeDay(makeEvent())).toBeNull();
			}
			expect(compositeService.getDayComposite).not.toHaveBeenCalled();

			compositeService.getDayComposite.mockResolvedValue({ entries: [], goalStatuses: [], dayPercentage: 0 });
			getQuery.mockReturnValue({ date: "2026-11-30" });
			await routes.compositeDay(makeEvent());
			expect(compositeService.getDayComposite).toHaveBeenCalledWith(7, "2026-11-30");
		});

		it("GET /api/record/[day] returns null for partial ISO dates, year zero, negative years, and invalid dates", async () => {
			for (const day of [undefined, "", "not-a-date", "0000-01-01", "2026", "2026-02-30", "-000001-01-01"]) {
				expect(await routes.recordDay(makeEvent(day == null ? {} : { day }))).toBeNull();
			}
			expect(dayRecordService.getDayRecord).not.toHaveBeenCalled();

			dayRecordService.getDayRecord.mockResolvedValue({ totalPercentage: 100, goalStatuses: [] });
			await routes.recordDay(makeEvent({ day: "2026-11-30" }));
			expect(dayRecordService.getDayRecord).toHaveBeenCalledWith(7, DateTime.utc(2026, 11, 30));
		});

		it("GET /api/entry/summary returns [] for invalid date, repeated params, partial range, or non-integer numbers", async () => {
			for (const query of [
				{ date: "not-a-date" },
				{ date: "2026-13-45" },
				{ date: ["2026-11-30", "2026-11-29"] },
				{ startTime: "abc", endTime: "def" },
				{ startTime: "100.5", endTime: "200" },
				{ startTime: "100" },
				{ endTime: "200" },
				{ minimumDuration: "abc" },
				{ minimumDuration: "-5" },
				{ minimumDuration: "1.5" },
			]) {
				getQuery.mockReturnValue(query);
				expect(await routes.entrySummary(makeEvent())).toEqual([]);
			}
			expect(entryService.getSummaryEntries).not.toHaveBeenCalled();

			entryService.getSummaryEntries.mockResolvedValue([]);
			getQuery.mockReturnValue({ startTime: "100", endTime: "200", minimumDuration: "30", overlapping: "true" });
			await routes.entrySummary(makeEvent());
			expect(entryService.getSummaryEntries).toHaveBeenCalledWith(7, {
				startTime: 100,
				endTime: 200,
				minimumDuration: 30,
				date: undefined,
				overlapping: true,
			});
		});

		it("GET /api/goaloverride/goals returns [] for invalid or repeated date before calling goalOverrideService", async () => {
			for (const date of [undefined, "not-a-date", ["2026-11-30", "2026-11-29"]]) {
				getQuery.mockReturnValue({ date });
				expect(await routes.goalOverrideGoals(makeEvent())).toEqual([]);
			}
			expect(goalOverrideService.getGoalsScoringDate).not.toHaveBeenCalled();
		});
	});

	describe("API-11, API-13, API-14: fractional timestamps, newTags, description, code, and timezoneName", () => {
		it("entry/create, entry/edit, and entry/split refuse fractional timestamps, invalid newTags, and invalid descriptions", async () => {
			const tooManyTags = Array.from({ length: 101 }, (_, i) => i + 1);
			for (const bad of [
				{ timeBucketId: 1, startTime: NOW_S - 60.5, endTime: NOW_S, newTags: [] },
				{ timeBucketId: 1, startTime: NOW_S - 600, endTime: NOW_S, newTags: "abc" },
				{ timeBucketId: 1, startTime: NOW_S - 600, endTime: NOW_S, newTags: [1.5] },
				{ timeBucketId: 1, startTime: NOW_S - 600, endTime: NOW_S, newTags: [3_000_000_000] },
				{ timeBucketId: 1, startTime: NOW_S - 600, endTime: NOW_S, newTags: tooManyTags },
				{ timeBucketId: 1, startTime: NOW_S - 600, endTime: NOW_S, description: "a".repeat(256), newTags: [] },
				{ timeBucketId: 1, startTime: NOW_S - 600, endTime: NOW_S, description: "hi\u0000x", newTags: [] },
				{ timeBucketId: 1, startTime: NOW_S - 600, endTime: NOW_S, description: { bad: true }, newTags: [] },
			]) {
				readBody.mockResolvedValue(bad);
				expect((await routes.entryCreate(makeEvent()) as ActionReply).Success).toBe(false);
			}

			for (const bad of [
				{ id: 1, startTime: NOW_S - 60.5 },
				{ id: 1, newTags: [0] },
				{ id: 1, newTags: [3_000_000_000] },
				{ id: 1, description: "a".repeat(256) },
				{ id: 1, description: "hi\u0000x" },
				{ id: 1, description: { bad: true } },
			]) {
				readBody.mockResolvedValue(bad);
				expect((await routes.entryEdit(makeEvent()) as ActionReply).Success).toBe(false);
			}

			for (const bad of [
				{ id: 1, splitTimestamp: NOW_S - 60.5 },
				{ id: 1, splitTimestamp: NOW_S - 60, firstDescription: "a".repeat(256) },
				{ id: 1, splitTimestamp: NOW_S - 60, secondDescription: "hi\u0000x" },
				{ id: 1, splitTimestamp: NOW_S - 60, firstDescription: { bad: true } },
			]) {
				readBody.mockResolvedValue(bad);
				expect((await routes.entrySplit(makeEvent()) as ActionReply).Success).toBe(false);
			}

			expect(entryService.createEntry).not.toHaveBeenCalled();
			expect(entryService.editEntry).not.toHaveBeenCalled();
			expect(entryService.splitEntry).not.toHaveBeenCalled();

			// Edit routes forward >100 tag IDs (both `expectedTags` and `newTags`)
			// to the service so legacy entries with >100 tags remain editable.
			entryService.editEntry.mockResolvedValue({ success: true });
			readBody.mockResolvedValue({ id: 1, newTags: tooManyTags, expectedTags: tooManyTags });
			expect((await routes.entryEdit(makeEvent()) as ActionReply).Success).toBe(true);
			expect(entryService.editEntry).toHaveBeenCalledWith(7, expect.objectContaining({
				id: 1,
				newTags: tooManyTags,
				expected: { tagIds: tooManyTags },
			}));
		});

		it("flow/new, flow/replace, flow/split, flow/stop, and flow/add-tag refuse malformed timestamps, newTags, description, and code", async () => {
			for (const bad of [
				{ timeBucketId: 1, startTime: NOW_S - 60.5 },
				{ timeBucketId: 1, newTags: 123 },
				{ timeBucketId: 1, newTags: [3_000_000_000] },
				{ timeBucketId: 1, description: "a".repeat(256) },
				{ timeBucketId: 1, description: "hi\u0000x" },
				{ timeBucketId: 1, description: { bad: true } },
				{ code: "WRK\u0000" },
			]) {
				readBody.mockResolvedValue(bad);
				expect((await routes.flowNew(makeEvent()) as ActionReply).Success).toBe(false);
				expect((await routes.flowReplace(makeEvent()) as ActionReply).Success).toBe(false);
			}

			for (const bad of [
				{ splitTimestamp: NOW_S - 60, splitTimeAgo: 60 },
				{ splitTimestamp: "abc" },
				{ splitTimeAgo: "abc" },
				{ splitTimeAgo: 30.5 },
				{ splitTimeAgo: -1 },
				{ splitTimestamp: NOW_S - 60.5 },
				{ splitTimeAgo: 60, newTags: 123 },
				{ splitTimeAgo: 60, description: "a".repeat(256) },
				{ splitTimeAgo: 60, code: "WRK\u0000" },
			]) {
				readBody.mockResolvedValue(bad);
				expect((await routes.flowSplit(makeEvent()) as ActionReply).Success).toBe(false);
			}

			readBody.mockResolvedValue({ endTime: NOW_S - 10.5 });
			expect((await routes.flowStop(makeEvent()) as ActionReply).Success).toBe(false);

			readBody.mockResolvedValue({ code: "TAG\u0000" });
			expect((await routes.flowAddTag(makeEvent()) as ActionReply).Success).toBe(false);

			expect(flowService.newFlow).not.toHaveBeenCalled();
			expect(flowService.replaceFlow).not.toHaveBeenCalled();
			expect(flowService.splitFlow).not.toHaveBeenCalled();
			expect(flowService.stopFlow).not.toHaveBeenCalled();
			expect(flowService.addTagToCurrentFlow).not.toHaveBeenCalled();

			// `flow/new` and `flow/split` reject >100 tags at the endpoint,
			// while `flow/replace` forwards them so `FlowService` can exempt an
			// unchanged stored tag set on a legacy running flow.
			const tooManyTags = Array.from({ length: 101 }, (_, i) => i + 1);
			readBody.mockResolvedValue({ timeBucketId: 1, newTags: tooManyTags });
			expect((await routes.flowNew(makeEvent()) as ActionReply).Success).toBe(false);
			expect(flowService.newFlow).not.toHaveBeenCalled();

			readBody.mockResolvedValue({ splitTimeAgo: 60, newTags: tooManyTags });
			expect((await routes.flowSplit(makeEvent()) as ActionReply).Success).toBe(false);
			expect(flowService.splitFlow).not.toHaveBeenCalled();

			flowService.replaceFlow.mockResolvedValue(true);
			readBody.mockResolvedValue({ timeBucketId: 1, newTags: tooManyTags });
			expect((await routes.flowReplace(makeEvent()) as ActionReply).Success).toBe(true);
			expect(flowService.replaceFlow).toHaveBeenCalledWith(7, expect.objectContaining({
				timeBucketId: 1,
				newTags: tooManyTags,
			}), { apiKeyId: null });
		});

		it("POST /api/user/timezone refuses NUL bytes, >255 chars, blanks, and non-strings before calling settingsService", async () => {
			for (const timezoneName of ["UTC\u0000", "z".repeat(256), "   ", 123, {}]) {
				readBody.mockResolvedValue({ timezoneName });
				expect((await routes.userTimezone(makeEvent()) as ActionReply).Success).toBe(false);
			}
			expect(settingsService.updateTimezoneByName).not.toHaveBeenCalled();
		});
	});

	describe("API-16: goal/delete, user/deleteApiKey, and flow/replace report Success: false when nothing existed", () => {
		it("POST /api/goal/delete surfaces missing vs stale-version errors from goalService", async () => {
			goalService.deleteGoal.mockResolvedValue({ success: false, error: "Goal not found or not authorized." });
			readBody.mockResolvedValue({ id: 999_999 });
			expect(await routes.goalDelete(makeEvent())).toMatchObject({
				Success: false,
				Message: "Goal not found or not authorized.",
			});

			goalService.deleteGoal.mockResolvedValue({ success: false, error: "This goal was changed somewhere else. Reload and try again." });
			readBody.mockResolvedValue({ id: 10 });
			expect(await routes.goalDelete(makeEvent())).toMatchObject({
				Success: false,
				Message: "This goal was changed somewhere else. Reload and try again.",
			});
		});

		it("POST /api/user/deleteApiKey distinguishes missing id from not-found key", async () => {
			apiKeyService.deleteApiKey.mockResolvedValue(false);
			readBody.mockResolvedValue({ id: 999_999 });

			const notFound = await routes.userDeleteApiKey(makeEvent()) as ActionReply;
			expect(notFound).toMatchObject({ Success: false, Message: "API key not found or not authorized" });

			readBody.mockResolvedValue({});
			const missingId = await routes.userDeleteApiKey(makeEvent()) as ActionReply;
			expect(missingId).toMatchObject({ Success: false, Message: "id is required" });
		});

		it("POST /api/flow/replace returns Success: false when flowService reports no running flow", async () => {
			flowService.replaceFlow.mockResolvedValue(false);
			readBody.mockResolvedValue({ timeBucketId: 1 });

			const res = await routes.flowReplace(makeEvent()) as ActionReply;
			expect(res).toMatchObject({ Success: false, Message: "Could not update flow" });
		});
	});
});
