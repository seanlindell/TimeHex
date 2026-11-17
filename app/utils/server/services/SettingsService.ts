import type { IDayRecordRepository } from "../repositories/interfaces/IDayRecordRepository";
import type { SettingsView } from "~~/shared/types/view/SettingsView";
import type { UserTimezoneView } from "~~/shared/types/view/UserTimezoneView";
import type {
	ISettingsService,
	UpdateSettingsInput,
	SettingsUser,
	SettingsUpdateResult,
	TimezoneUpdateResult,
} from "./interfaces/ISettingsService";
import type { ISettingsRepository } from "../repositories/interfaces/ISettingsRepository";
import type { IUserRepository } from "../repositories/interfaces/IUserRepository";
import type { ITimezoneRepository } from "../repositories/interfaces/ITimezoneRepository";
import type { ITransactionManager } from "../interfaces/ITransactionManager";
import { isDayCompletionStyle } from "~~/shared/utils/dayCompletionStyle";

interface SettingsServiceDependencies {
    dayRecordRepository: IDayRecordRepository;
	settingsRepository: ISettingsRepository;
	userRepository: IUserRepository;
	timezoneRepository: ITimezoneRepository;
	transactionManager: ITransactionManager;
}

export class SettingsService implements ISettingsService {
	private dayRecordRepository: IDayRecordRepository;
	private settingsRepository: ISettingsRepository;
	private userRepository: IUserRepository;
	private timezoneRepository: ITimezoneRepository;
	private transactionManager: ITransactionManager;

	constructor({
        dayRecordRepository,
		settingsRepository,
		userRepository,
		timezoneRepository,
		transactionManager,
	}: SettingsServiceDependencies) {
		this.dayRecordRepository = dayRecordRepository;
		this.settingsRepository = settingsRepository;
		this.userRepository = userRepository;
		this.timezoneRepository = timezoneRepository;
		this.transactionManager = transactionManager;
	}

	async getUserSettings(userId: number): Promise<SettingsView | null> {
		const settings = await this.settingsRepository.getUserSettingsView(userId);
		if (settings == null) return null;

		return {
			Username: settings.username ?? "",
			Email: settings.email ?? "",
			EmailVerified: settings.emailVerified ?? false,
			TimezoneId: settings.timezone_id,
			EntryFillType: settings.entry_fill_type,
			GoalPercentageCalculationType: settings.goal_percentage_calculation_type,
			DayCompletionStyle: settings.day_completion_style,
		};
	}

	async updateUserSettings(
		currentUser: SettingsUser,
		input: UpdateSettingsInput,
	): Promise<SettingsUpdateResult> {
		const existingEmailUsers = await this.userRepository.getOtherUserByEmail(
			input.email,
			currentUser.id,
		);
		if (existingEmailUsers.length > 0) {
			return {
				Success: false,
				Message: "Email already in use",
				MarkEmailVerified: false,
			};
		}

		if (
			input.dayCompletionStyle !== undefined &&
			!isDayCompletionStyle(input.dayCompletionStyle)
		) {
			return {
				Success: false,
				Message: "Unknown day completion style",
				MarkEmailVerified: false,
			};
		}

		const dayCompletionStyle = input.dayCompletionStyle;
		return await this.transactionManager.run(async () => {
			const previousSettings =
				await this.settingsRepository.getSettingsByUserId(currentUser.id, true);

			await this.settingsRepository.updateSettings(currentUser.id, {
				timezone_id: input.timeZoneId,
				entry_fill_type: input.entryFillType,
				goal_percentage_calculation_type: input.percentageCalculationType,
				day_completion_style: dayCompletionStyle,
			});

			const markEmailVerified =
				currentUser.emailVerified && currentUser.email === input.email;

			await this.userRepository.updateUserProfile(currentUser.id, {
				username: input.username,
				email: input.email.trim(),
				email_verified: markEmailVerified,
			});

			if (
				previousSettings != null &&
				previousSettings.timezone_id !== input.timeZoneId
			) {
				await this.clearTimezoneCache(currentUser.id);
				await this.ensureBaseline(currentUser.id, previousSettings.timezone_id);
				await this.timezoneRepository.createTimezoneHistory({
					user_id: currentUser.id,
					timezone_id: input.timeZoneId,
					changed_at: Math.floor(Date.now() / 1000),
					changed_by: currentUser.username,
				});
			}

			return {
				Success: true,
				Message: "Settings updated",
				MarkEmailVerified: markEmailVerified,
			};
		});
	}

	async getUserTimezone(userId: number): Promise<UserTimezoneView | null> {
		const timezone = await this.settingsRepository.getUserTimezone(userId);
		if (timezone == null) return null;

		return {
			TimezoneId: timezone.timezoneId,
			TimezoneName: timezone.timezoneName,
		};
	}

	async updateTimezoneByName(
		userId: number,
		username: string,
		timezoneName: string,
	): Promise<TimezoneUpdateResult> {
		const timezone =
			await this.timezoneRepository.getTimezoneByName(timezoneName);
		if (timezone == null) {
			return { Success: false, Message: `Unknown timezone: ${timezoneName}` };
		}

		// Update the saved timezone and record the change together so they commit or roll back as one.
		await this.transactionManager.run(async () => {
			const previousSettings =
				await this.settingsRepository.getSettingsByUserId(userId, true);
			await this.settingsRepository.updateSettings(userId, {
				timezone_id: timezone.id,
			});

			if (
				previousSettings != null &&
				previousSettings.timezone_id !== timezone.id
			) {
				await this.clearTimezoneCache(userId);
				await this.ensureBaseline(userId, previousSettings.timezone_id);
				await this.timezoneRepository.createTimezoneHistory({
					user_id: userId,
					timezone_id: timezone.id,
					changed_at: Math.floor(Date.now() / 1000),
					changed_by: username,
				});
			}
		});

		return { Success: true, Message: "Timezone updated" };
	}
	private async clearTimezoneCache(userId: number): Promise<void> {
        // Rounded timestamps (and instance clock skew) can reopen a cached day.
        await this.dayRecordRepository.deleteDayRecordGoalInstancesByUserId(userId);
        await this.dayRecordRepository.deleteDayRecordsByUserId(userId);
    }

    private async ensureBaseline(
		userId: number,
		timezoneId: number,
	): Promise<void> {
		if (
			(await this.timezoneRepository.getTimezoneHistory(userId)).length === 0
		) {
			await this.timezoneRepository.createTimezoneHistory({
				user_id: userId,
				timezone_id: timezoneId,
				changed_at: 0,
				changed_by: "baseline",
			});
		}
	}
}
