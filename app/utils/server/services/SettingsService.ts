import type { SettingsView } from "~~/shared/types/view/SettingsView";
import type {
    ISettingsService,
    UpdateSettingsInput,
    SettingsUser,
    SettingsUpdateResult,
} from "./interfaces/ISettingsService";
import type { ISettingsRepository } from "../repositories/interfaces/ISettingsRepository";
import type { IUserRepository } from "../repositories/interfaces/IUserRepository";
import type { ITimezoneRepository } from "../repositories/interfaces/ITimezoneRepository";

interface SettingsServiceDependencies {
  settingsRepository: ISettingsRepository;
  userRepository: IUserRepository;
  timezoneRepository: ITimezoneRepository;
}

export class SettingsService implements ISettingsService {

    private settingsRepository: ISettingsRepository;
    private userRepository: IUserRepository;
    private timezoneRepository: ITimezoneRepository;

    constructor({ settingsRepository, userRepository, timezoneRepository }: SettingsServiceDependencies) {
        this.settingsRepository = settingsRepository;
        this.userRepository = userRepository;
        this.timezoneRepository = timezoneRepository;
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
        };
    }

    async updateUserSettings(currentUser: SettingsUser, input: UpdateSettingsInput): Promise<SettingsUpdateResult> {
        const existingEmailUsers = await this.userRepository.getOtherUserByEmail(input.email, currentUser.id);
        if (existingEmailUsers.length > 0) {
            return { Success: false, Message: "Email already in use", MarkEmailVerified: false };
        }

        const previousSettings = await this.settingsRepository.getSettingsByUserId(currentUser.id);

        await this.settingsRepository.updateSettings(currentUser.id, {
            timezone_id: input.timeZoneId,
            entry_fill_type: input.entryFillType,
            goal_percentage_calculation_type: input.percentageCalculationType,
        });

        const markEmailVerified = currentUser.emailVerified && currentUser.email === input.email;

        await this.userRepository.updateUserProfile(currentUser.id, {
            username: input.username,
            email: input.email.trim(),
            email_verified: markEmailVerified,
        });

        if (previousSettings != null && previousSettings.timezone_id !== input.timeZoneId) {
            await this.timezoneRepository.createTimezoneHistory({
                user_id: currentUser.id,
                timezone_id: input.timeZoneId,
                changed_at: Math.floor(Date.now() / 1000),
                changed_by: currentUser.username,
            });
        }

        return { Success: true, Message: "Settings updated", MarkEmailVerified: markEmailVerified };
    }
}
