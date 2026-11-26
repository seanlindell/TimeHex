import { describe, it, expect, beforeEach, vi } from "vitest";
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

const ZONE = "America/New_York";

describe("GoalOverrideService", () => {
	let goalOverrideRepository: IGoalOverrideRepository;
	let goalRepository: IGoalRepository;
	let settingsRepository: ISettingsRepository;
	let dayRecordRepository: IDayRecordRepository;
	let service: GoalOverrideService;

	beforeEach(() => {
		goalOverrideRepository = mockGoalOverrideRepository();
		goalRepository = mockGoalRepository();
		settingsRepository = mockSettingsRepository();
		dayRecordRepository = mockDayRecordRepository();
		const dayCacheService = new DayCacheService({ transactionManager: mockTransactionManager(), dayRecordRepository, timezoneService: mockTimezoneService() });
		service = new GoalOverrideService({ dayCacheService, goalOverrideRepository, goalRepository });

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
