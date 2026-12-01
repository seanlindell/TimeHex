import type { DayCacheService } from "./DayCacheService";
import { DateTime } from "luxon";
import type { GoalOverride } from "~~/shared/types/service/GoalOverride";
import type { GoalOverride as RepositoryGoalOverride } from "~~/shared/types/repository/GoalOverride";
import type { IGoalOverrideService, GoalOverrideInput, GoalOverrideResult } from "./interfaces/IGoalOverrideService";
import type { IGoalOverrideRepository } from "../repositories/interfaces/IGoalOverrideRepository";
import type { IGoalRepository } from "../repositories/interfaces/IGoalRepository";
import type { ITimezoneService } from "./interfaces/ITimezoneService";
import goalVersionAt from "../goalVersionAt";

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
     * Checks the input and finds the goal version the override belongs on.
     *
     * Editing a goal versions it, and a day is scored by the version active at
     * the day's last second (`PercentageService`, through `DayRecordService`).
     * An override stored on any other version is never read. The caller names
     * whichever version it has — the override page lists only the current
     * ones, the day summary the one that scored that day — so the override is
     * stored on the version of the same goal that is active on its date
     * (COR2-4). An edit moves the overrides for its own day and later onto
     * the new version (`GoalService.updateGoal`), which keeps that true.
     *
     * The redirect happens only where the versions are linked beyond doubt
     * (`goalVersionAt`); anything less is refused rather than guessed, since a
     * wrong guess would change another goal's score.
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

        if (!DateTime.fromISO(input.date).isValid) return invalid("Invalid date.");
        if (input.reason.trim().length === 0) return invalid("A reason is required.");
        if (input.minimum != null && input.minimum < 0) return invalid("Minimum must not be negative.");
        if (input.maximum != null && input.maximum < 0) return invalid("Maximum must not be negative.");
        if (input.minimum != null && input.maximum != null && input.minimum > input.maximum)
            return invalid("Minimum must not exceed maximum.");

        const goal = await this.goalRepository.getGoalByIdUnscoped(input.timeGoalId);
        if (goal == null || goal.user_id !== userId) return invalid("Goal not found.");

        // The same day bounds the day records are scored and cached by. A date
        // the account's clock skipped (a time zone change across the date line)
        // has no length and never gets a record, so an override for it could
        // never show.
        const timeline = await this.timezoneService.getTimeline(userId);
        const { dayStart, nextDayStart } = timeline.bounds(input.date);
        if (dayStart === nextDayStart) return invalid("That date was skipped when your time zone changed.");

        const periods = await this.goalRepository.getGoalVersionPeriodsByUserId(userId);
        const goalId = goalVersionAt(periods, goal.id, nextDayStart - 1);
        if (goalId == null)
            return invalid("This goal was not active on that day. Set the override from that day's summary instead.");

        return { goalId, error: null };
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
