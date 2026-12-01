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
import { buildGoalOverride } from "../helpers/fixtures";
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

		// Goal 1 has been active since the epoch, so every date resolves to it.
		vi.mocked(goalRepository.getGoalVersionPeriodsByUserId).mockResolvedValue([
			{ time_goal_id: 1, code: "G", start_time: 0, end_time: null },
		]);

		vi.mocked(settingsRepository.getUserTimezone).mockResolvedValue({ timezoneId: 1, timezoneName: ZONE });
	});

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

		it("rejects a duplicate override for the same goal and day", async () => {
			vi.mocked(goalOverrideRepository.getOverridesByGoalIdsAndDate).mockResolvedValue([
				buildGoalOverride({ id: 5, time_goal_id: 1, date: "2026-06-10" }),
			]);

			const result = await service.createOverride(7, input);

			expect(result.success).toBe(false);
			expect(result.error).toContain("already exists");
			expect(goalOverrideRepository.createOverride).not.toHaveBeenCalled();
		});

		describe("on a goal that has been edited", () => {
			// Goal 1 was edited at the start of 2026-06-01 (New York), which made
			// goal 2 its current version.
			const edit = DateTime.fromISO("2026-06-01T09:00", { zone: ZONE }).toSeconds();

			beforeEach(() => {
				vi.mocked(goalRepository.getGoalVersionPeriodsByUserId).mockResolvedValue([
					{ time_goal_id: 1, code: "G", start_time: 0, end_time: edit },
					{ time_goal_id: 2, code: "G", start_time: edit, end_time: null },
				]);
			});

			it("stores an override for a day before the edit on the version that scored it (COR2-4)", async () => {
				vi.mocked(goalRepository.getGoalByIdUnscoped).mockResolvedValue(repoGoal({ id: 2 }));

				await service.createOverride(7, { ...input, timeGoalId: 2, date: "2026-05-31" });

				expect(goalOverrideRepository.createOverride).toHaveBeenCalledWith(expect.objectContaining({ time_goal_id: 1 }));
			});

			it("stores an override for the edit's own day, and later, on the new version", async () => {
				await service.createOverride(7, { ...input, timeGoalId: 1, date: "2026-06-01" });
				await service.createOverride(7, { ...input, timeGoalId: 1, date: "2026-06-10" });

				expect(goalOverrideRepository.createOverride).toHaveBeenNthCalledWith(1, expect.objectContaining({ time_goal_id: 2 }));
				expect(goalOverrideRepository.createOverride).toHaveBeenNthCalledWith(2, expect.objectContaining({ time_goal_id: 2 }));
			});

			it("checks for an existing override on the version it resolved to", async () => {
				vi.mocked(goalRepository.getGoalByIdUnscoped).mockResolvedValue(repoGoal({ id: 2 }));

				await service.createOverride(7, { ...input, timeGoalId: 2, date: "2026-05-31" });

				expect(goalOverrideRepository.getOverridesByGoalIdsAndDate).toHaveBeenCalledWith([1], "2026-05-31");
			});
		});

		it("refuses a day on which no version of the goal was active", async () => {
			vi.mocked(goalRepository.getGoalVersionPeriodsByUserId).mockResolvedValue([
				{ time_goal_id: 1, code: "G", start_time: DateTime.fromISO("2026-06-01", { zone: ZONE }).toSeconds(), end_time: null },
			]);

			const result = await service.createOverride(7, { ...input, date: "2026-05-20" });

			expect(result.success).toBe(false);
			expect(result.error).toContain("This goal was not active on that day.");
			expect(goalOverrideRepository.createOverride).not.toHaveBeenCalled();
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

		it("resolves the version by the day bounds of the account's time zone history (review pass 1)", async () => {
			// Tokyo until 2024-04-08 16:00 UTC, Los Angeles after. Tokyo's 8th
			// ended at 15:00 UTC; a goal edited at 15:30 UTC scored the 8th with
			// its old version, as the cached day record does.
			const edit = DateTime.fromISO("2024-04-08T15:30:00Z").toSeconds();
			timezoneService.getTimeline = vi.fn().mockResolvedValue(new TimezoneTimeline(
				[{ ChangedAt: 0, Zone: "Asia/Tokyo" }, { ChangedAt: DateTime.fromISO("2024-04-08T16:00:00Z").toSeconds(), Zone: "America/Los_Angeles" }],
				"America/Los_Angeles",
			));
			vi.mocked(goalRepository.getGoalVersionPeriodsByUserId).mockResolvedValue([
				{ time_goal_id: 1, code: "G", start_time: 0, end_time: edit },
				{ time_goal_id: 2, code: "G", start_time: edit, end_time: null },
			]);
			vi.mocked(goalRepository.getGoalByIdUnscoped).mockResolvedValue(repoGoal({ id: 2 }));

			await service.createOverride(7, { ...input, timeGoalId: 2, date: "2024-04-08" });

			expect(goalOverrideRepository.createOverride).toHaveBeenCalledWith(expect.objectContaining({ time_goal_id: 1 }));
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
