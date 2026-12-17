import { describe, it, expect, beforeEach, vi } from "vitest";
import { DateTime } from "luxon";
import { GoalOverrideService } from "~~/app/utils/server/services/GoalOverrideService";
import {
	mockGoalOverrideRepository,
	mockGoalRepository,
	mockSettingsRepository,
	mockDayRecordRepository,
	mockTimezoneService,
	mockTransactionManager,
} from "../helpers/mocks";
import { DayCacheService } from "~~/app/utils/server/services/DayCacheService";
import type { IDayRecordRepository } from "~~/app/utils/server/repositories/interfaces/IDayRecordRepository";
import { buildFullTimeGoal, buildGoalOverride } from "../helpers/fixtures";
import type { IGoalOverrideRepository } from "~~/app/utils/server/repositories/interfaces/IGoalOverrideRepository";
import type { IGoalRepository } from "~~/app/utils/server/repositories/interfaces/IGoalRepository";
import type { ISettingsRepository } from "~~/app/utils/server/repositories/interfaces/ISettingsRepository";
import type { GoalOverrideInput } from "~~/app/utils/server/services/interfaces/IGoalOverrideService";
import type { Goal as RepositoryGoal } from "~~/shared/types/repository/Goal";
import type { ITimezoneService } from "~~/app/utils/server/services/interfaces/ITimezoneService";
import { TimezoneTimeline } from "~~/app/utils/server/services/timezoneTimeline";

const ZONE = "America/New_York";

describe("GoalOverrideService", () => {
	let goalOverrideRepository: IGoalOverrideRepository;
	let goalRepository: IGoalRepository;
	let settingsRepository: ISettingsRepository;
	let dayRecordRepository: IDayRecordRepository;
	let timezoneService: ITimezoneService;
	let service: GoalOverrideService;

	beforeEach(() => {
		goalOverrideRepository = mockGoalOverrideRepository();
		goalRepository = mockGoalRepository();
		settingsRepository = mockSettingsRepository();
		dayRecordRepository = mockDayRecordRepository();
		const dayCacheService = new DayCacheService({ transactionManager: mockTransactionManager(), dayRecordRepository, timezoneService: mockTimezoneService() });
		timezoneService = mockTimezoneService();
		service = new GoalOverrideService({ dayCacheService, goalOverrideRepository, goalRepository, timezoneService });

		// Goal 1 has been active since the epoch, so it scores every date.
		versions([{ goalId: 1, start: 0, end: null }]);

		vi.mocked(settingsRepository.getUserTimezone).mockResolvedValue({ timezoneId: 1, timezoneName: ZONE });
	});

	/** Answers `getActiveGoalIdsAt` from a list of goal versions' periods. */
	const versions = (periods: { goalId: number; start: number; end: number | null }[]) =>
		vi.mocked(goalRepository.getActiveGoalIdsAt).mockImplementation(async (_userId, timestamp) =>
			periods.filter(({ start, end }) => start <= timestamp && (end == null || end > timestamp)).map(({ goalId }) => goalId));

	const repoGoal = (overrides: Partial<RepositoryGoal> = {}): RepositoryGoal => ({
		id: 1,
		name: "Goal",
		code: "G",
		color: "#fff",
		user_id: 7,
		favorite: false,
		weight: "1",
		hash: null,
		...overrides,
	});

	const input: GoalOverrideInput = {
		timeGoalId: 1,
		date: "2026-06-10",
		minimum: 60,
		maximum: 120,
		reason: "Sick day",
	};

	describe("getOverrideById", () => {
		it("returns null when the override does not exist", async () => {
			vi.mocked(goalOverrideRepository.getOverrideById).mockResolvedValue(null);

			expect(await service.getOverrideById(9, 7)).toBeNull();
		});

		it("returns null when the override's goal belongs to another user", async () => {
			vi.mocked(goalOverrideRepository.getOverrideById).mockResolvedValue(buildGoalOverride({ id: 9 }));
			vi.mocked(goalRepository.getGoalByIdUnscoped).mockResolvedValue(repoGoal({ user_id: 999 }));

			expect(await service.getOverrideById(9, 7)).toBeNull();
		});

		it("maps an owned override to the service model", async () => {
			vi.mocked(goalOverrideRepository.getOverrideById).mockResolvedValue(
				buildGoalOverride({ id: 9, time_goal_id: 1, date: "2026-06-10", minimum: 60, maximum: 120, reason: "Sick day" }),
			);
			vi.mocked(goalRepository.getGoalByIdUnscoped).mockResolvedValue(repoGoal());

			expect(await service.getOverrideById(9, 7)).toEqual({
				Id: 9,
				TimeGoalId: 1,
				Date: "2026-06-10",
				Minimum: 60,
				Maximum: 120,
				Reason: "Sick day",
			});
		});
	});

	describe("createOverride", () => {
		beforeEach(() => {
			vi.mocked(goalRepository.getGoalByIdUnscoped).mockResolvedValue(repoGoal());
		});

		it("creates the override and clears the cached days", async () => {
			const result = await service.createOverride(7, input);

			expect(result).toEqual({ success: true, error: null });
			expect(goalOverrideRepository.createOverride).toHaveBeenCalledWith({
				time_goal_id: 1,
				date: "2026-06-10",
				minimum: 60,
				maximum: 120,
				reason: "Sick day",
			});
			// Cleared under the cache lock, rebuilt when next read.
			expect(dayRecordRepository.invalidateCache).toHaveBeenCalledWith(7);
		});

		it("rejects a goal owned by another user", async () => {
			vi.mocked(goalRepository.getGoalByIdUnscoped).mockResolvedValue(repoGoal({ user_id: 999 }));

			const result = await service.createOverride(7, input);

			expect(result.success).toBe(false);
			expect(goalOverrideRepository.createOverride).not.toHaveBeenCalled();
		});

		it("rejects an invalid date, a blank reason, and an inverted min/max window", async () => {
			expect((await service.createOverride(7, { ...input, date: "not-a-date" })).success).toBe(false);
			expect((await service.createOverride(7, { ...input, reason: "   " })).success).toBe(false);
			expect((await service.createOverride(7, { ...input, minimum: 200, maximum: 100 })).success).toBe(false);
			expect(goalOverrideRepository.createOverride).not.toHaveBeenCalled();
		});

		it("rejects NaN/fractional/over-ceiling bounds, >255 or NUL reasons, and out-of-range goal IDs (#282, API-8)", async () => {
			for (const bad of [
				{ ...input, minimum: Number.NaN },
				{ ...input, maximum: 120.5 },
				{ ...input, minimum: 604_801, maximum: null },
				{ ...input, reason: "r".repeat(256) },
				{ ...input, reason: "bad\u0000reason" },
				{ ...input, reason: { bad: true } as unknown as string },
				{ ...input, timeGoalId: 3_000_000_000 },
			]) {
				expect((await service.createOverride(7, bad)).success).toBe(false);
			}
			expect(goalOverrideRepository.createOverride).not.toHaveBeenCalled();
		});

		it("rejects a duplicate override for the same goal and day", async () => {
			vi.mocked(goalOverrideRepository.getOverridesByGoalIdsAndDate).mockResolvedValue([
				buildGoalOverride({ id: 5, time_goal_id: 1, date: "2026-06-10" }),
			]);

			const result = await service.createOverride(7, input);

			expect(result.success).toBe(false);
			expect(result.error).toContain("already exists");
			expect(goalOverrideRepository.createOverride).not.toHaveBeenCalled();
		});

		it("rejects a date that is not a plain yyyy-MM-dd, such as a timestamp with an offset (review pass 2)", async () => {
			for (const date of ["2026-06-10T00:30:00+02:00", "2026-06-10T12:00", "20260610", "2026-02-30"])
				expect(await service.createOverride(7, { ...input, date })).toEqual({ success: false, error: "Invalid date." });
			expect(goalOverrideRepository.createOverride).not.toHaveBeenCalled();
		});

		describe("on a goal that has been edited", () => {
			// Goal 1 was edited on 2026-06-01 (New York), which made goal 2 its
			// current version.
			const edit = DateTime.fromISO("2026-06-01T09:00", { zone: ZONE }).toSeconds();

			beforeEach(() => {
				versions([{ goalId: 1, start: 0, end: edit }, { goalId: 2, start: edit, end: null }]);
			});

			it("stores an override for a day before the edit on the version that scored it (COR2-4)", async () => {
				expect(await service.createOverride(7, { ...input, timeGoalId: 1, date: "2026-05-31" })).toEqual({ success: true, error: null });

				expect(goalOverrideRepository.createOverride).toHaveBeenCalledWith(expect.objectContaining({ time_goal_id: 1 }));
				expect(goalOverrideRepository.getOverridesByGoalIdsAndDate).toHaveBeenCalledWith([1], "2026-05-31");
			});

			it("refuses another version of the goal for that day instead of guessing (review pass 2)", async () => {
				vi.mocked(goalRepository.getGoalByIdUnscoped).mockResolvedValue(repoGoal({ id: 2 }));

				const result = await service.createOverride(7, { ...input, timeGoalId: 2, date: "2026-05-31" });

				expect(result.success).toBe(false);
				expect(result.error).toContain("did not score that day");
				expect(goalOverrideRepository.createOverride).not.toHaveBeenCalled();
			});

			it("refuses the superseded version for the edit's own day and later", async () => {
				expect((await service.createOverride(7, { ...input, timeGoalId: 1, date: "2026-06-01" })).success).toBe(false);
				expect((await service.createOverride(7, { ...input, timeGoalId: 1, date: "2026-06-10" })).success).toBe(false);
				expect(goalOverrideRepository.createOverride).not.toHaveBeenCalled();
			});
		});

		it("asks about the last second of the day in the account's time zone", async () => {
			await service.createOverride(7, input);

			expect(goalRepository.getActiveGoalIdsAt).toHaveBeenCalledWith(
				7, DateTime.fromISO("2026-06-11", { zone: ZONE }).toSeconds() - 1,
			);
		});

		it("refuses a date the account's clock skipped when its time zone changed (review pass 1)", async () => {
			// Honolulu to Kiritimati at 2024-04-09 10:00 UTC: Honolulu's 2024-04-09
			// had begun, and Kiritimati was already into the 10th, so the 9th has
			// no length.
			const changedAt = DateTime.fromISO("2024-04-09T10:00:00Z").toSeconds();
			timezoneService.getTimeline = vi.fn().mockResolvedValue(new TimezoneTimeline(
				[{ ChangedAt: 0, Zone: "Pacific/Honolulu" }, { ChangedAt: changedAt, Zone: "Pacific/Kiritimati" }],
				"Pacific/Kiritimati",
			));

			const skipped = await service.createOverride(7, { ...input, date: "2024-04-09" });
			const normal = await service.createOverride(7, { ...input, date: "2024-04-08" });

			expect(skipped).toEqual({ success: false, error: "That date was skipped when your time zone changed." });
			expect(normal).toEqual({ success: true, error: null });
			expect(goalOverrideRepository.createOverride).toHaveBeenCalledTimes(1);
		});

		it("judges the day by the bounds of the account's time zone history (review pass 1)", async () => {
			// Tokyo until 2024-04-08 16:00 UTC, Los Angeles after. Tokyo's 8th
			// ended at 15:00 UTC; a goal edited at 15:30 UTC scored the 8th with
			// its old version, as the cached day record does.
			const edit = DateTime.fromISO("2024-04-08T15:30:00Z").toSeconds();
			timezoneService.getTimeline = vi.fn().mockResolvedValue(new TimezoneTimeline(
				[{ ChangedAt: 0, Zone: "Asia/Tokyo" }, { ChangedAt: DateTime.fromISO("2024-04-08T16:00:00Z").toSeconds(), Zone: "America/Los_Angeles" }],
				"America/Los_Angeles",
			));
			versions([{ goalId: 1, start: 0, end: edit }, { goalId: 2, start: edit, end: null }]);

			expect((await service.createOverride(7, { ...input, timeGoalId: 1, date: "2024-04-08" })).success).toBe(true);
			vi.mocked(goalRepository.getGoalByIdUnscoped).mockResolvedValue(repoGoal({ id: 2 }));
			expect((await service.createOverride(7, { ...input, timeGoalId: 2, date: "2024-04-08" })).success).toBe(false);
		});
	});

	describe("getGoalsScoringDate", () => {
		it("lists the versions that score the date, by the last second of its day", async () => {
			const edit = DateTime.fromISO("2026-06-01T09:00", { zone: ZONE }).toSeconds();
			versions([{ goalId: 1, start: 0, end: edit }, { goalId: 2, start: edit, end: null }]);
			vi.mocked(goalRepository.getGoalsWithRelationsByIds).mockImplementation(async (ids) =>
				ids.map((id) => buildFullTimeGoal({ id, name: `Goal ${id}` })));

			expect((await service.getGoalsScoringDate(7, "2026-05-31")).map((goal) => goal.Id)).toEqual([1]);
			expect((await service.getGoalsScoringDate(7, "2026-06-01")).map((goal) => goal.Id)).toEqual([2]);
		});

		it("lists nothing for a malformed date or a day before any goal", async () => {
			versions([{ goalId: 1, start: DateTime.fromISO("2026-06-01", { zone: ZONE }).toSeconds(), end: null }]);

			expect(await service.getGoalsScoringDate(7, "2026-06-01T00:00:00Z")).toEqual([]);
			expect(await service.getGoalsScoringDate(7, "2026-05-20")).toEqual([]);
			expect(goalRepository.getGoalsWithRelationsByIds).not.toHaveBeenCalled();
		});
	});

	describe("updateOverride", () => {
		beforeEach(() => {
			vi.mocked(goalOverrideRepository.getOverrideById).mockResolvedValue(
				buildGoalOverride({ id: 9, time_goal_id: 1, date: "2026-06-10" }),
			);
			vi.mocked(goalRepository.getGoalByIdUnscoped).mockResolvedValue(repoGoal());
		});

		it("returns a failure when the override is missing or unowned", async () => {
			vi.mocked(goalOverrideRepository.getOverrideById).mockResolvedValue(null);

			const result = await service.updateOverride(7, 9, input);

			expect(result.success).toBe(false);
			expect(goalOverrideRepository.updateOverride).not.toHaveBeenCalled();
		});

		it("updates the override and refreshes the day once when the date is unchanged", async () => {
			// The duplicate check finding only the override being edited is not a conflict.
			vi.mocked(goalOverrideRepository.getOverridesByGoalIdsAndDate).mockResolvedValue([
				buildGoalOverride({ id: 9, time_goal_id: 1, date: "2026-06-10" }),
			]);

			const result = await service.updateOverride(7, 9, input);

			expect(result).toEqual({ success: true, error: null });
			expect(goalOverrideRepository.updateOverride).toHaveBeenCalledWith(9, {
				time_goal_id: 1,
				date: "2026-06-10",
				minimum: 60,
				maximum: 120,
				reason: "Sick day",
			});
			// Cleared under the cache lock, rebuilt when next read.
			expect(dayRecordRepository.invalidateCache).toHaveBeenCalledWith(7);
		});

		it("clears the cached days when the date changes", async () => {
			const result = await service.updateOverride(7, 9, { ...input, date: "2026-06-12" });

			expect(result.success).toBe(true);
			// Cleared under the cache lock, rebuilt when next read.
			expect(dayRecordRepository.invalidateCache).toHaveBeenCalledWith(7);
		});

		it("rejects moving onto a day where the goal already has another override", async () => {
			vi.mocked(goalOverrideRepository.getOverridesByGoalIdsAndDate).mockResolvedValue([
				buildGoalOverride({ id: 5, time_goal_id: 1, date: "2026-06-12" }),
			]);

			const result = await service.updateOverride(7, 9, { ...input, date: "2026-06-12" });

			expect(result.success).toBe(false);
			expect(goalOverrideRepository.updateOverride).not.toHaveBeenCalled();
		});

		it("exempts a legacy bound above 604,800s when submitted unchanged, while refusing a new one", async () => {
			vi.mocked(goalOverrideRepository.getOverrideById).mockResolvedValue(
				buildGoalOverride({ id: 9, time_goal_id: 1, date: "2026-06-10", minimum: 60, maximum: 700_000 }),
			);

			expect(await service.updateOverride(7, 9, { ...input, minimum: 60, maximum: 700_000, reason: "Updated note" }))
				.toEqual({ success: true, error: null });

			expect((await service.updateOverride(7, 9, { ...input, minimum: 60, maximum: 700_001, reason: "Updated note" })).success)
				.toBe(false);
		});
	});

	describe("deleteOverride", () => {
		it("returns a failure when the override is missing", async () => {
			vi.mocked(goalOverrideRepository.getOverrideById).mockResolvedValue(null);

			const result = await service.deleteOverride(9, 7);

			expect(result.success).toBe(false);
			expect(goalOverrideRepository.deleteOverride).not.toHaveBeenCalled();
		});

		it("deletes an owned override and clears the cached days", async () => {
			vi.mocked(goalOverrideRepository.getOverrideById).mockResolvedValue(
				buildGoalOverride({ id: 9, time_goal_id: 1, date: "2026-06-10" }),
			);
			vi.mocked(goalRepository.getGoalByIdUnscoped).mockResolvedValue(repoGoal());

			const result = await service.deleteOverride(9, 7);

			expect(result).toEqual({ success: true, error: null });
			expect(goalOverrideRepository.deleteOverride).toHaveBeenCalledWith(9);
			// Cleared under the cache lock, rebuilt when next read.
			expect(dayRecordRepository.invalidateCache).toHaveBeenCalledWith(7);
		});
	});
});
