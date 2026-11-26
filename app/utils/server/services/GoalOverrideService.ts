import type { DayCacheService } from "./DayCacheService";
import { DateTime } from "luxon";
import type { GoalOverride } from "~~/shared/types/service/GoalOverride";
import type { GoalOverride as RepositoryGoalOverride } from "~~/shared/types/repository/GoalOverride";
import type { IGoalOverrideService, GoalOverrideInput, GoalOverrideResult } from "./interfaces/IGoalOverrideService";
import type { IGoalOverrideRepository } from "../repositories/interfaces/IGoalOverrideRepository";
import type { IGoalRepository } from "../repositories/interfaces/IGoalRepository";

interface GoalOverrideServiceDependencies {
  dayCacheService: DayCacheService;
  goalOverrideRepository: IGoalOverrideRepository;
  goalRepository: IGoalRepository;

}

export class GoalOverrideService implements IGoalOverrideService {

    private goalOverrideRepository: IGoalOverrideRepository;
    private goalRepository: IGoalRepository;

    private dayCacheService: DayCacheService;

    constructor({ dayCacheService, goalOverrideRepository, goalRepository }: GoalOverrideServiceDependencies) {
        this.dayCacheService = dayCacheService;
        this.goalOverrideRepository = goalOverrideRepository;
        this.goalRepository = goalRepository;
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

    private async validateInput(userId: number, input: GoalOverrideInput): Promise<string | null> {
        if (!DateTime.fromISO(input.date).isValid) return "Invalid date.";
        if (input.reason.trim().length === 0) return "A reason is required.";
        if (input.minimum != null && input.minimum < 0) return "Minimum must not be negative.";
        if (input.maximum != null && input.maximum < 0) return "Maximum must not be negative.";
        if (input.minimum != null && input.maximum != null && input.minimum > input.maximum)
            return "Minimum must not exceed maximum.";

        const goal = await this.goalRepository.getGoalByIdUnscoped(input.timeGoalId);
        if (goal == null || goal.user_id !== userId) return "Goal not found.";

        return null;
    }

    async getOverrideById(overrideId: number, userId: number): Promise<GoalOverride | null> {
        const override = await this.getOwnedOverride(overrideId, userId);
        return override == null ? null : this.toServiceModel(override);
    }

    async createOverride(userId: number, input: GoalOverrideInput): Promise<GoalOverrideResult> {
        return await this.dayCacheService.mutate(userId, async () => this.createOverrideLocked(userId, input));
    }

    private async createOverrideLocked(userId: number, input: GoalOverrideInput): Promise<GoalOverrideResult> {
        const validationError = await this.validateInput(userId, input);
        if (validationError != null) return { success: false, error: validationError };

        const existing = await this.goalOverrideRepository.getOverridesByGoalIdsAndDate([input.timeGoalId], input.date);
        if (existing.length > 0)
            return { success: false, error: "An override already exists for this goal on this day." };

        await this.goalOverrideRepository.createOverride({
            time_goal_id: input.timeGoalId,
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

        const validationError = await this.validateInput(userId, input);
        if (validationError != null) return { success: false, error: validationError };

        const existing = await this.goalOverrideRepository.getOverridesByGoalIdsAndDate([input.timeGoalId], input.date);
        if (existing.some((other) => other.id !== overrideId))
            return { success: false, error: "An override already exists for this goal on this day." };

        await this.goalOverrideRepository.updateOverride(overrideId, {
            time_goal_id: input.timeGoalId,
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
