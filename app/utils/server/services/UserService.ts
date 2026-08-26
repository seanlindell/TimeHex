import type { User } from "~~/shared/types/service/User";
import type { User as RepositoryUser } from "~~/shared/types/repository/User";
import type { LoginMethodsView } from "~~/shared/types/view/LoginMethodsView";
import type { IUserService, RegisterUserInput, AppleLoginOutcome } from "./interfaces/IUserService";
import type { AppleIdentity } from "./interfaces/IAppleAuthService";
import type { IUserRepository } from "../repositories/interfaces/IUserRepository";
import type { ITimezoneRepository } from "../repositories/interfaces/ITimezoneRepository";
import type { ISettingsRepository } from "../repositories/interfaces/ISettingsRepository";
import type { IDashboardWidgetRepository } from "../repositories/interfaces/IDashboardWidgetRepository";
import type { ITagRepository } from "../repositories/interfaces/ITagRepository";
import type { IFlowRepository } from "../repositories/interfaces/IFlowRepository";
import type { IEntryRepository } from "../repositories/interfaces/IEntryRepository";
import type { IDayRecordRepository } from "../repositories/interfaces/IDayRecordRepository";
import type { IGoalRepository } from "../repositories/interfaces/IGoalRepository";
import type { IGoalOverrideRepository } from "../repositories/interfaces/IGoalOverrideRepository";
import type { IBucketRepository } from "../repositories/interfaces/IBucketRepository";
import type { IApiKeyRepository } from "../repositories/interfaces/IApiKeyRepository";
import type { IEmailVerificationTokenRepository } from "../repositories/interfaces/IEmailVerificationTokenRepository";
import type { IPasswordResetTokenRepository } from "../repositories/interfaces/IPasswordResetTokenRepository";
import type { IAccountDeletionTokenRepository } from "../repositories/interfaces/IAccountDeletionTokenRepository";
import type { ITransactionManager } from "../interfaces/ITransactionManager";
import { DEFAULT_DASHBOARD } from "~~/shared/widgets/catalog";
import { DEFAULT_TIMEZONE_NAME } from "./TimezoneService";

interface UserServiceDependencies {
  userRepository: IUserRepository;
  timezoneRepository: ITimezoneRepository;
  settingsRepository: ISettingsRepository;
  dashboardWidgetRepository: IDashboardWidgetRepository;
  tagRepository: ITagRepository;
  flowRepository: IFlowRepository;
  entryRepository: IEntryRepository;
  dayRecordRepository: IDayRecordRepository;
  goalRepository: IGoalRepository;
  goalOverrideRepository: IGoalOverrideRepository;
  bucketRepository: IBucketRepository;
  apiKeyRepository: IApiKeyRepository;
  emailVerificationTokenRepository: IEmailVerificationTokenRepository;
  passwordResetTokenRepository: IPasswordResetTokenRepository;
  accountDeletionTokenRepository: IAccountDeletionTokenRepository;
  transactionManager: ITransactionManager;
}

export class UserService implements IUserService {

    private userRepository: IUserRepository;
    private timezoneRepository: ITimezoneRepository;
    private settingsRepository: ISettingsRepository;
    private dashboardWidgetRepository: IDashboardWidgetRepository;
    private tagRepository: ITagRepository;
    private flowRepository: IFlowRepository;
    private entryRepository: IEntryRepository;
    private dayRecordRepository: IDayRecordRepository;
    private goalRepository: IGoalRepository;
    private goalOverrideRepository: IGoalOverrideRepository;
    private bucketRepository: IBucketRepository;
    private apiKeyRepository: IApiKeyRepository;
    private emailVerificationTokenRepository: IEmailVerificationTokenRepository;
    private passwordResetTokenRepository: IPasswordResetTokenRepository;
    private accountDeletionTokenRepository: IAccountDeletionTokenRepository;
    private transactionManager: ITransactionManager;

    constructor({
        userRepository,
        timezoneRepository,
        settingsRepository,
        dashboardWidgetRepository,
        tagRepository,
        flowRepository,
        entryRepository,
        dayRecordRepository,
        goalRepository,
        goalOverrideRepository,
        bucketRepository,
        apiKeyRepository,
        emailVerificationTokenRepository,
        passwordResetTokenRepository,
        accountDeletionTokenRepository,
        transactionManager,
    }: UserServiceDependencies) {
        this.userRepository = userRepository;
        this.timezoneRepository = timezoneRepository;
        this.settingsRepository = settingsRepository;
        this.dashboardWidgetRepository = dashboardWidgetRepository;
        this.tagRepository = tagRepository;
        this.flowRepository = flowRepository;
        this.entryRepository = entryRepository;
        this.dayRecordRepository = dayRecordRepository;
        this.goalRepository = goalRepository;
        this.goalOverrideRepository = goalOverrideRepository;
        this.bucketRepository = bucketRepository;
        this.apiKeyRepository = apiKeyRepository;
        this.emailVerificationTokenRepository = emailVerificationTokenRepository;
        this.passwordResetTokenRepository = passwordResetTokenRepository;
        this.accountDeletionTokenRepository = accountDeletionTokenRepository;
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
            AppleId: user.apple_id,
            SuspendedUntil: user.suspended_until,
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

    async getUsersByEmailOrAppleId(email: string, appleId: string): Promise<User[]> {
        const users = await this.userRepository.getUsersByEmailOrAppleId(email, appleId);
        return users.map((user) => this.toServiceModel(user));
    }

    async getUserByAppleId(appleId: string): Promise<User | null> {
        const user = await this.userRepository.getUserByAppleId(appleId);
        return user == null ? null : this.toServiceModel(user);
    }

    async getActiveSuspension(userId: number): Promise<number | null> {
        const suspendedUntil = await this.userRepository.getSuspensionByUserId(userId);

        // A lapsed suspension is simply not a suspension: the column is left in
        // place as a record of what happened rather than being cleared.
        return suspendedUntil !== null && suspendedUntil > Date.now() ? suspendedUntil : null;
    }

    async getLoginMethods(userId: number): Promise<LoginMethodsView> {
        const user = await this.userRepository.getUserById(userId);
        return {
            Google: user?.google_id != null,
            Apple: user?.apple_id != null,
            Password: user?.password != null,
        };
    }

    async createUser(input: RegisterUserInput): Promise<number> {
        // Look up the timezone before opening the transaction (a read, no need to
        // hold a transaction for it). Resolving the default by name rather than by
        // a hard-coded id keeps this working on any correctly seeded database.
        const timezone =
            (await this.timezoneRepository.getTimezoneByName(input.timezone))
            ?? (await this.timezoneRepository.getTimezoneByName(DEFAULT_TIMEZONE_NAME));

        if (timezone == null) {
            throw new Error(
                `Cannot create an account: the time_zones table has no "${DEFAULT_TIMEZONE_NAME}" row. The database is not seeded.`,
            );
        }

        const userTimezoneId = timezone.id;

        // The user, their settings, and their default dashboard are dependent
        // writes — commit them together or not at all.
        return await this.transactionManager.run(async () => {
            const userId = await this.userRepository.createUser({
                username: input.username,
                email: input.email,
                password: input.password ?? undefined,
                google_id: input.googleId ?? undefined,
                apple_id: input.appleId ?? undefined,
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

    async linkAppleAccount(userId: number, appleId: string): Promise<boolean> {
        return await this.userRepository.updateUserAppleId(userId, appleId);
    }

    async unlinkAppleAccount(userId: number): Promise<boolean> {
        return await this.userRepository.updateUserAppleId(userId, null);
    }

    async tryLinkAppleAccount(userId: number, appleId: string): Promise<"linked" | "already_linked_to_other"> {
        const existingUser = await this.userRepository.getUserByAppleId(appleId);

        if (existingUser != null && existingUser.id !== userId) {
            return "already_linked_to_other";
        }

        if (existingUser == null) {
            await this.userRepository.updateUserAppleId(userId, appleId);
        }

        return "linked";
    }

    async findOrCreateAppleUser(
        identity: AppleIdentity,
        fullName: string | undefined,
        timezone: string,
        allowSignup: boolean,
    ): Promise<AppleLoginOutcome> {
        // Match by Apple user id first, then by the Apple-verified email — the
        // same implicit email linking the Google flow does. Relay emails won't
        // match an existing account, so the Apple id is persisted on the first
        // email match to keep future logins working.
        const existingUsers = identity.Email != null
            ? await this.userRepository.getUsersByEmailOrAppleId(identity.Email, identity.AppleUserId)
            : [await this.userRepository.getUserByAppleId(identity.AppleUserId)].filter((user) => user != null);

        const matchedUser =
            existingUsers.find((user) => user.apple_id === identity.AppleUserId) ?? existingUsers[0];

        if (matchedUser != null) {
            if (matchedUser.apple_id == null) {
                await this.userRepository.updateUserAppleId(matchedUser.id, identity.AppleUserId);
            }

            return {
                Status: "ok",
                UserId: matchedUser.id,
                Username: matchedUser.username,
                Email: matchedUser.email,
                EmailVerified: matchedUser.email_verified,
            };
        }

        if (!allowSignup) {
            return { Status: "signups_disabled" };
        }

        if (identity.Email == null) {
            // Apple omits the email claim in rare cases (e.g. a stale
            // authorization); without it there is no account to create.
            return { Status: "email_missing" };
        }

        // Apple only sends the name on first authorization; fall back to the
        // email's local part (which for relay addresses is an opaque handle).
        const providedName = fullName?.trim() ?? "";
        const username = providedName.length > 0 ? providedName : identity.Email.split("@")[0]!;

        const userId = await this.createUser({
            username: username,
            email: identity.Email,
            appleId: identity.AppleUserId,
            emailVerified: identity.EmailVerified,
            password: undefined,
            timezone: timezone,
        });

        return {
            Status: "ok",
            UserId: userId,
            Username: username,
            Email: identity.Email,
            EmailVerified: identity.EmailVerified,
        };
    }

    async deleteAccount(userId: number): Promise<boolean> {
        // Every row the user owns must disappear together — one transaction,
        // deleting children before their parents to satisfy FK constraints.
        await this.transactionManager.run(async () => {
            await this.tagRepository.deleteEntryTagsByUserId(userId);
            await this.tagRepository.deleteFlowTagsByUserId(userId);
            await this.tagRepository.deleteTagsByUserId(userId);
            // A user only ever has one flow, so this clears them all.
            await this.flowRepository.deleteCurrentFlow(userId);
            await this.entryRepository.deleteEntriesByUserId(userId);
            await this.dayRecordRepository.deleteDayRecordGoalInstancesByUserId(userId);
            await this.dayRecordRepository.deleteDayRecordsByUserId(userId);
            await this.goalOverrideRepository.deleteOverridesByUserId(userId);
            await this.goalRepository.deleteGoalRangesByUserId(userId);
            await this.goalRepository.deleteGoalBucketsByUserId(userId);
            await this.goalRepository.deleteGoalPeriodsByUserId(userId);
            await this.goalRepository.deleteGoalsByUserId(userId);
            await this.bucketRepository.deleteBucketsByUserId(userId);
            await this.settingsRepository.deleteSettingsByUserId(userId);
            await this.timezoneRepository.deleteTimezoneHistoryByUserId(userId);
            await this.apiKeyRepository.deleteApiKeysByUserId(userId);
            await this.emailVerificationTokenRepository.deleteTokensByUserId(userId);
            await this.passwordResetTokenRepository.deleteTokensByUserId(userId);
            await this.accountDeletionTokenRepository.deleteTokensByUserId(userId);
            await this.dashboardWidgetRepository.deleteWidgetsByUserId(userId);
            await this.userRepository.deleteUserById(userId);
        });

        return true;
    }
}
