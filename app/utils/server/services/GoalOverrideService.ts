import type { DayCacheService } from "./DayCacheService";
import type { GoalOverride } from "~~/shared/types/service/GoalOverride";
import type { Goal } from "~~/shared/types/service/Goal";
import type { GoalOverride as RepositoryGoalOverride } from "~~/shared/types/repository/GoalOverride";
import type { IGoalOverrideService, GoalOverrideInput, GoalOverrideResult } from "./interfaces/IGoalOverrideService";
import type { IGoalOverrideRepository } from "../repositories/interfaces/IGoalOverrideRepository";
import type { IGoalRepository } from "../repositories/interfaces/IGoalRepository";
import type { ITimezoneService } from "./interfaces/ITimezoneService";
import isIsoDate from "~~/shared/utils/isIsoDate";

interface GoalOverrideServiceDependencies {
  dayCacheService: DayCacheService;
  goalOverrideRepository: IGoalOverrideRepository;
  goalRepository: IGoalRepository;
  timezoneService: ITimezoneService;
}

export class GoalOverrideService implements IGoalOverrideService {

    private goalOverrideRepository: IGoalOverrideRepository;
    private goalRepository: IGoalRepository;

    private timezoneService: ITimezoneService;

    private dayCacheService: DayCacheService;

    constructor({ dayCacheService, goalOverrideRepository, goalRepository, timezoneService }: GoalOverrideServiceDependencies) {
        this.dayCacheService = dayCacheService;
        this.goalOverrideRepository = goalOverrideRepository;
        this.goalRepository = goalRepository;
        this.timezoneService = timezoneService;
    }

    private toServiceModel(override: RepositoryGoalOverride): GoalOverride {
        return {
            Id: override.id,
            TimeGoalId: override.time_goal_id,
            Date: override.date,
            Minimum: override.minimum,
            Maximum: override.maximum,
            Reason: override.reason,
        };
    }

    /** Fetches an override and verifies it belongs to one of the user's goals. */
    private async getOwnedOverride(overrideId: number, userId: number): Promise<RepositoryGoalOverride | null> {
        const override = await this.goalOverrideRepository.getOverrideById(overrideId);
        if (override == null) return null;

        const goal = await this.goalRepository.getGoalByIdUnscoped(override.time_goal_id);
        if (goal == null || goal.user_id !== userId) return null;

        return override;
    }

    /**
     * Checks the input, including that the override can take effect.
     *
     * Editing a goal versions it, and a day is scored by the version active at
     * the day's last second (`PercentageService`, through `DayRecordService`).
     * An override stored on any other version is never read, so it is accepted
     * only on the version that scores its date (COR2-4), and refused with a
     * reason otherwise rather than reported as saved. Nothing records which
     * versions belong to one goal, so the service does not guess a different
     * version for the caller: inferring it from the periods linked unrelated
     * goals (review passes 1 and 2). The day summary and the override form it
     * opens offer the versions that scored the day; an edit moves the
     * overrides for its own day and later onto the new version
     * (`GoalService.updateGoal`), which keeps future overrides applying.
     *
     * The day is the account's day as its time zone history draws it, the same
     * bounds the cached day records use. The live day view and Goal Progress
     * still draw "today" in the settings zone (#271), so for some hours after a
     * westward zone change the two can disagree about which version scores it.
     */
    private async validateInput(
        userId: number,
        input: GoalOverrideInput,
    ): Promise<{ goalId: number; error: null } | { goalId: null; error: string }> {
        const invalid = (error: string) => ({ goalId: null, error });

        // Exactly the documented yyyy-MM-dd: Luxon would also accept a timestamp
        // with an offset, which could name one day here and another once
        // PostgreSQL cast it to a date.
        if (!isIsoDate(input.date)) return invalid("Invalid date.");
        if (input.reason.trim().length === 0) return invalid("A reason is required.");
        if (input.minimum != null && input.minimum < 0) return invalid("Minimum must not be negative.");
        if (input.maximum != null && input.maximum < 0) return invalid("Maximum must not be negative.");
        if (input.minimum != null && input.maximum != null && input.minimum > input.maximum)
            return invalid("Minimum must not exceed maximum.");

        const goal = await this.goalRepository.getGoalByIdUnscoped(input.timeGoalId);
        if (goal == null || goal.user_id !== userId) return invalid("Goal not found.");

        const scoringGoalIds = await this.scoringGoalIds(userId, input.date);
        if (scoringGoalIds == null) return invalid("That date was skipped when your time zone changed.");
        if (!scoringGoalIds.includes(goal.id))
            return invalid("This version of the goal did not score that day. Pick the goal from that day's goal list.");

        return { goalId: goal.id, error: null };
    }

    /** The ids of the goal versions that score `date`, or null for a date the account's clock skipped. */
    private async scoringGoalIds(userId: number, date: string): Promise<number[] | null> {
        // The same day bounds the day records are scored and cached by. A date
        // the account's clock skipped (a time zone change across the date line)
        // has no length and never gets a record.
        const timeline = await this.timezoneService.getTimeline(userId);
        const { dayStart, nextDayStart } = timeline.bounds(date);
        if (dayStart === nextDayStart) return null;

        return await this.goalRepository.getActiveGoalIdsAt(userId, nextDayStart - 1);
    }

    async getGoalsScoringDate(userId: number, date: string): Promise<Goal[]> {
        if (!isIsoDate(date)) return [];

        const goalIds = await this.scoringGoalIds(userId, date);
        if (goalIds == null || goalIds.length === 0) return [];

        const goals = await this.goalRepository.getGoalsWithRelationsByIds(goalIds);
        return goals
            .map((goal) => ({
                Id: goal.id,
                Name: goal.name,
                Code: goal.code,
                Color: goal.color,
                UserId: goal.user_id,
                Favorite: goal.favorite,
                Weight: goal.weight,
                Hash: goal.hash,
            }))
            .sort((a, b) => a.Name.localeCompare(b.Name));
    }

    async getOverrideById(overrideId: number, userId: number): Promise<GoalOverride | null> {
        const override = await this.getOwnedOverride(overrideId, userId);
        return override == null ? null : this.toServiceModel(override);
    }

    async createOverride(userId: number, input: GoalOverrideInput): Promise<GoalOverrideResult> {
        return await this.dayCacheService.mutate(userId, async () => this.createOverrideLocked(userId, input));
    }

    private async createOverrideLocked(userId: number, input: GoalOverrideInput): Promise<GoalOverrideResult> {
        const validated = await this.validateInput(userId, input);
        if (validated.goalId == null) return { success: false, error: validated.error };

        const existing = await this.goalOverrideRepository.getOverridesByGoalIdsAndDate([validated.goalId], input.date);
        if (existing.length > 0)
            return { success: false, error: "An override already exists for this goal on this day." };

        await this.goalOverrideRepository.createOverride({
            time_goal_id: validated.goalId,
            date: input.date,
            minimum: input.minimum,
            maximum: input.maximum,
            reason: input.reason.trim(),
        });

        return { success: true, error: null };
    }

    async updateOverride(userId: number, overrideId: number, input: GoalOverrideInput): Promise<GoalOverrideResult> {
        return await this.dayCacheService.mutate(userId, async () => this.updateOverrideLocked(userId, overrideId, input));
    }

    private async updateOverrideLocked(userId: number, overrideId: number, input: GoalOverrideInput): Promise<GoalOverrideResult> {
        const override = await this.getOwnedOverride(overrideId, userId);
        if (override == null) return { success: false, error: "Override not found." };

        const validated = await this.validateInput(userId, input);
        if (validated.goalId == null) return { success: false, error: validated.error };

        const existing = await this.goalOverrideRepository.getOverridesByGoalIdsAndDate([validated.goalId], input.date);
        if (existing.some((other) => other.id !== overrideId))
            return { success: false, error: "An override already exists for this goal on this day." };

        await this.goalOverrideRepository.updateOverride(overrideId, {
            time_goal_id: validated.goalId,
            date: input.date,
            minimum: input.minimum,
            maximum: input.maximum,
            reason: input.reason.trim(),
        });

        return { success: true, error: null };
    }

    async deleteOverride(overrideId: number, userId: number): Promise<GoalOverrideResult> {
        return await this.dayCacheService.mutate(userId, async () => this.deleteOverrideLocked(overrideId, userId));
    }

    private async deleteOverrideLocked(overrideId: number, userId: number): Promise<GoalOverrideResult> {
        const override = await this.getOwnedOverride(overrideId, userId);
        if (override == null) return { success: false, error: "Override not found." };

        await this.goalOverrideRepository.deleteOverride(overrideId);

        return { success: true, error: null };
    }
}
