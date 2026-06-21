import type { User } from "~~/shared/types/service/User";
import type { User as RepositoryUser } from "~~/shared/types/repository/User";
import type { LoginMethodsView } from "~~/shared/types/view/LoginMethodsView";
import type { IUserService, RegisterUserInput } from "./interfaces/IUserService";
import type { IUserRepository } from "../repositories/interfaces/IUserRepository";
import type { ITimezoneRepository } from "../repositories/interfaces/ITimezoneRepository";
import type { ISettingsRepository } from "../repositories/interfaces/ISettingsRepository";
import type { IDashboardWidgetRepository } from "../repositories/interfaces/IDashboardWidgetRepository";
import type { ITransactionManager } from "../interfaces/ITransactionManager";
import { DEFAULT_DASHBOARD } from "~~/shared/widgets/catalog";

interface UserServiceDependencies {
  userRepository: IUserRepository;
  timezoneRepository: ITimezoneRepository;
  settingsRepository: ISettingsRepository;
  dashboardWidgetRepository: IDashboardWidgetRepository;
  transactionManager: ITransactionManager;
}

export class UserService implements IUserService {

    private userRepository: IUserRepository;
    private timezoneRepository: ITimezoneRepository;
    private settingsRepository: ISettingsRepository;
    private dashboardWidgetRepository: IDashboardWidgetRepository;
    private transactionManager: ITransactionManager;

    constructor({ userRepository, timezoneRepository, settingsRepository, dashboardWidgetRepository, transactionManager }: UserServiceDependencies) {
        this.userRepository = userRepository;
        this.timezoneRepository = timezoneRepository;
        this.settingsRepository = settingsRepository;
        this.dashboardWidgetRepository = dashboardWidgetRepository;
        this.transactionManager = transactionManager;
    }

    private toServiceModel(user: RepositoryUser): User {
        return {
            Id: user.id,
            Username: user.username,
            Email: user.email,
            EmailVerified: user.email_verified,
            Password: user.password,
            GoogleId: user.google_id,
        };
    }

    async getUserByEmail(email: string): Promise<User | null> {
        const user = await this.userRepository.getUserByEmail(email);
        return user == null ? null : this.toServiceModel(user);
    }

    async getUserById(userId: number): Promise<User | null> {
        const user = await this.userRepository.getUserById(userId);
        return user == null ? null : this.toServiceModel(user);
    }

    async getUsersByEmailOrGoogleId(email: string, googleId: string): Promise<User[]> {
        const users = await this.userRepository.getUsersByEmailOrGoogleId(email, googleId);
        return users.map((user) => this.toServiceModel(user));
    }

    async getLoginMethods(userId: number): Promise<LoginMethodsView> {
        const user = await this.userRepository.getUserById(userId);
        return {
            Google: user?.google_id != null,
            Password: user?.password != null,
        };
    }

    async createUser(input: RegisterUserInput): Promise<number> {
        // Look up the timezone before opening the transaction (a read, no need to
        // hold a transaction for it).
        const matchingTimezone = await this.timezoneRepository.getTimezoneByName(input.timezone);
        const userTimezoneId = matchingTimezone != null ? matchingTimezone.id : 155;

        // The user, their settings, and their default dashboard are dependent
        // writes — commit them together or not at all.
        return await this.transactionManager.run(async () => {
            const userId = await this.userRepository.createUser({
                username: input.username,
                email: input.email,
                password: input.password ?? undefined,
                google_id: input.googleId ?? undefined,
                email_verified: input.emailVerified,
            });

            await this.settingsRepository.createSettings({
                user_id: userId,
                timezone_id: userTimezoneId,
                entry_fill_type: "end_time",
            });

            // Seed the default dashboard so new users start with the same widgets
            // that existing users were backfilled with.
            await this.dashboardWidgetRepository.insertWidgets(
                DEFAULT_DASHBOARD.map((widgetType, index) => ({
                    user_id: userId,
                    widget_type: widgetType,
                    position: index,
                    config: null,
                })),
            );

            return userId;
        });
    }

    async linkGoogleAccount(userId: number, googleId: string): Promise<boolean> {
        return await this.userRepository.updateUserGoogleId(userId, googleId);
    }

    async unlinkGoogleAccount(userId: number): Promise<boolean> {
        return await this.userRepository.updateUserGoogleId(userId, null);
    }
}
