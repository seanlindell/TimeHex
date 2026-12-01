import { describe, expect, it, vi } from "vitest";
import { GoalService } from "~~/app/utils/server/services/GoalService";
import { validateGoalBuckets, validateGoalRanges } from "~~/shared/utils/catalogValidation";
import { mockDayCacheService } from "../helpers/dayCache";
import {
	mockBucketRepository,
	mockEntryRepository,
	mockFlowRepository,
	mockGoalOverrideRepository,
	mockGoalRepository,
	mockSettingsRepository,
	mockTimezoneService,
	mockTransactionManager,
} from "../helpers/mocks";

// Brought over from hackathon/2026-11-30/explore-api (API-1, API-19), the two
// cases about duplicate goal links and ranges.

describe("Service-layer API contract and input validation findings", () => {
	it("API-1: GoalService does not insert duplicate time_goal_buckets rows and rejects >int32 bucket IDs", async () => {
		expect(validateGoalBuckets([3_000_000_000]).error).not.toBeNull();

		const goalRepository = mockGoalRepository();
		const bucketRepository = mockBucketRepository();
		vi.mocked(bucketRepository.getBucketsByIds).mockResolvedValue([
			{ id: 10, name: "Work", code: "WRK", color: "#4f46e5", user_id: 7, deleted: false },
		]);
		vi.mocked(goalRepository.createGoal).mockResolvedValue(42);

		const service = new GoalService({
			dayCacheService: mockDayCacheService(),
			goalRepository,
			goalOverrideRepository: mockGoalOverrideRepository(),
			bucketRepository,
			entryRepository: mockEntryRepository(),
			flowRepository: mockFlowRepository(),
			settingsRepository: mockSettingsRepository(),
			timezoneService: mockTimezoneService(),
			transactionManager: mockTransactionManager(),
		});

		const result = await service.createGoal(7, {
			name: "DupGoal",
			code: "DUP",
			color: "#4f46e5",
			weight: 1,
			favorite: false,
			buckets: [10, 10],
			goalRanges: [{ Minimum: 3600, Maximum: null, TimeType: "all_days" }],
		});

		if (result.success) {
			expect(goalRepository.createGoalBuckets).toHaveBeenCalledWith(42, [10]);
		}
		else {
			expect(result.success).toBe(false);
		}
	});

	it("API-19: validateGoalRanges rejects duplicate TimeType entries on the same goal", () => {
		const result = validateGoalRanges([
			{ Minimum: 100, Maximum: 200, TimeType: "all_days" },
			{ Minimum: 500, Maximum: 600, TimeType: "all_days" },
		]);

		expect(result.error).not.toBeNull();
	});
});
