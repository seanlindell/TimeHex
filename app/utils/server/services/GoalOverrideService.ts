import { DateTime } from "luxon";
import type { GoalOverride } from "~~/shared/types/service/GoalOverride";
import type { GoalOverride as RepositoryGoalOverride } from "~~/shared/types/repository/GoalOverride";
import type { IGoalOverrideService, GoalOverrideInput, GoalOverrideResult } from "./interfaces/IGoalOverrideService";
import type { IGoalOverrideRepository } from "../repositories/interfaces/IGoalOverrideRepository";
import type { IGoalRepository } from "../repositories/interfaces/IGoalRepository";
import type { ISettingsRepository } from "../repositories/interfaces/ISettingsRepository";
import type { IDayRecordService } from "./interfaces/IDayRecordService";

interface GoalOverrideServiceDependencies {
  goalOverrideRepository: IGoalOverrideRepository;
  goalRepository: IGoalRepository;
  settingsRepository: ISettingsRepository;
  dayRecordService: IDayRecordService;
}

export class GoalOverrideService implements IGoalOverrideService {

    private goalOverrideRepository: IGoalOverrideRepository;
    private goalRepository: IGoalRepository;
    private settingsRepository: ISettingsRepository;
    private dayRecordService: IDayRecordService;

    constructor({ goalOverrideRepository, goalRepository, settingsRepository, dayRecordService }: GoalOverrideServiceDependencies) {
        this.goalOverrideRepository = goalOverrideRepository;
        this.goalRepository = goalRepository;
        this.settingsRepository = settingsRepository;
        this.dayRecordService = dayRecordService;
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

    /** Re-derives the cached day record (and its goal instances) for an affected date. */
    private async refreshDayRecord(userId: number, date: string): Promise<void> {
        const userTimezone = await this.settingsRepository.getUserTimezone(userId);
        const dt = DateTime.fromISO(date, { zone: userTimezone?.timezoneName ?? "America/New_York" });
        await this.dayRecordService.getDayRecord(userId, dt, true);
    }

    async getOverrideById(overrideId: number, userId: number): Promise<GoalOverride | null> {
        const override = await this.getOwnedOverride(overrideId, userId);
        return override == null ? null : this.toServiceModel(override);
    }

    async createOverride(userId: number, input: GoalOverrideInput): Promise<GoalOverrideResult> {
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

        await this.refreshDayRecord(userId, input.date);

        return { success: true, error: null };
    }

    async updateOverride(userId: number, overrideId: number, input: GoalOverrideInput): Promise<GoalOverrideResult> {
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

        await this.refreshDayRecord(userId, input.date);
        if (override.date !== input.date) {
            await this.refreshDayRecord(userId, override.date);
        }

        return { success: true, error: null };
    }

    async deleteOverride(overrideId: number, userId: number): Promise<GoalOverrideResult> {
        const override = await this.getOwnedOverride(overrideId, userId);
        if (override == null) return { success: false, error: "Override not found." };

        await this.goalOverrideRepository.deleteOverride(overrideId);

        await this.refreshDayRecord(userId, override.date);

        return { success: true, error: null };
    }
}
