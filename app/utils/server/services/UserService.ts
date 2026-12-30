import type { User } from "~~/shared/types/service/User";
import type { User as RepositoryUser } from "~~/shared/types/repository/User";
import type { LoginMethodsView } from "~~/shared/types/view/LoginMethodsView";
import type {
    IUserService,
    RegisterUserInput,
    AppleLoginOutcome,
    AccountAccess,
    AccountDeletionOutcome,
    DeleteAccountOptions,
    GoogleIdentity,
    GoogleLoginOutcome,
    ProviderLinkOutcome,
    ProviderUnlinkOutcome,
} from "./interfaces/IUserService";
import type { AppleIdentity } from "./interfaces/IAppleAuthService";
import type { IUserRepository } from "../repositories/interfaces/IUserRepository";
import { UserIdentityConflictError } from "../repositories/interfaces/IUserRepository";
import {
    SignupsClosedError,
    AccountBillingUnconfirmedError,
    AccountStillSubscribedError,
    InvalidAccountDeletionTokenError,
} from "./interfaces/IUserService";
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
import type { IEmailChangeRequestRepository } from "../repositories/interfaces/IEmailChangeRequestRepository";
import type { IBillingService } from "./interfaces/IBillingService";
import type { IRateLimitService } from "./interfaces/IRateLimitService";
import type { ITransactionManager } from "../interfaces/ITransactionManager";
import { DEFAULT_DASHBOARD } from "~~/shared/widgets/catalog";
import { normalizeEmail, sameEmail } from "~~/shared/utils/email";
import { parseBoundedString, VARCHAR_MAX_LENGTH } from "~~/shared/utils/inputValidation";
import { DEFAULT_TIMEZONE_NAME } from "./TimezoneService";
import type { IAppleTokenService } from "./interfaces/IAppleTokenService";
import type { IBrowserTriggerRepository } from "../repositories/interfaces/IBrowserTriggerRepository";
import type { IClientAuthorizationCodeRepository } from "../repositories/interfaces/IClientAuthorizationCodeRepository";
import type { IOAuthRepository } from "../repositories/interfaces/IOAuthRepository";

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
  emailChangeRequestRepository: IEmailChangeRequestRepository;
  browserTriggerRepository: IBrowserTriggerRepository;
  clientAuthorizationCodeRepository: IClientAuthorizationCodeRepository;
  oauthRepository: IOAuthRepository;
  appleTokenService: IAppleTokenService;
  billingService: IBillingService;
  rateLimitService: IRateLimitService;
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
    private emailChangeRequestRepository: IEmailChangeRequestRepository;
    private browserTriggerRepository: IBrowserTriggerRepository;
    private clientAuthorizationCodeRepository: IClientAuthorizationCodeRepository;
    private oauthRepository: IOAuthRepository;
    private appleTokenService: IAppleTokenService;
    private billingService: IBillingService;
    private rateLimitService: IRateLimitService;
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
        emailChangeRequestRepository,
        browserTriggerRepository,
        clientAuthorizationCodeRepository,
        oauthRepository,
        appleTokenService,
        billingService,
        rateLimitService,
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
        this.emailChangeRequestRepository = emailChangeRequestRepository;
        this.browserTriggerRepository = browserTriggerRepository;
        this.clientAuthorizationCodeRepository = clientAuthorizationCodeRepository;
        this.oauthRepository = oauthRepository;
        this.appleTokenService = appleTokenService;
        this.billingService = billingService;
        this.rateLimitService = rateLimitService;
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
            SubscriptionStatus: user.subscription_status,
            PaidThrough: user.paid_through,
            BillingCustomerId: user.billing_customer_id,
            BillingSubscriptionId: user.billing_subscription_id,
            BillingSubscriptionCreatedAt: user.billing_subscription_created_at,
            SubscriptionCancelsAt: user.subscription_cancels_at,
            SubscriptionResumesAt: user.subscription_resumes_at,
            SubscriptionUpdatedAt: user.subscription_updated_at,
            ComplimentarySince: user.complimentary_since,
            ComplimentaryUntil: user.complimentary_until,
            ComplimentaryReason: user.complimentary_reason,
            SessionVersion: user.session_version,
        };
    }

    async getUserByEmail(email: string): Promise<User | null> {
        const normalized = normalizeEmail(email);
        if (normalized.length === 0 || normalized.includes("\u0000") || [...normalized].length > VARCHAR_MAX_LENGTH) return null;
        const user = await this.userRepository.getUserByEmail(normalized);
        return user == null ? null : this.toServiceModel(user);
    }

    async getUsersByEmail(email: string): Promise<User[]> {
        const normalized = normalizeEmail(email);
        if (normalized.length === 0 || normalized.includes("\u0000") || [...normalized].length > VARCHAR_MAX_LENGTH) return [];
        const matched = await this.userRepository.getUsersByEmail(normalized);
        return matched.map((user) => this.toServiceModel(user));
    }

    async getUserById(userId: number): Promise<User | null> {
        const user = await this.userRepository.getUserById(userId);
        return user == null ? null : this.toServiceModel(user);
    }

    async getActiveSuspension(userId: number): Promise<number | null> {
        const access = await this.getAccountAccess(userId);
        return access.Exists ? access.SuspendedUntil : null;
    }

    async getAccountAccess(userId: number): Promise<AccountAccess> {
        const state = await this.userRepository.getAccountStateByUserId(userId);
        if (state === null) return { Exists: false };

        // A lapsed suspension is simply not a suspension: the column is left in
        // place as a record of what happened rather than being cleared.
        const suspendedUntil = state.suspended_until;
        return {
            Exists: true,
            SuspendedUntil: suspendedUntil !== null && suspendedUntil > Date.now() ? suspendedUntil : null,
            SessionVersion: state.session_version,
        };
    }

    async changePassword(userId: number, currentPasswordHash: string, newPasswordHash: string): Promise<number | null> {
        // Under the per-account auth-token lock, like a reset: the change and
        // the deletion of every outstanding reset link commit together, so a
        // link already sitting in a mailbox (or with whoever read it) cannot
        // replace the password just chosen, and a reset racing this change
        // either finishes first (the conditional update then matches nothing)
        // or finds its link gone.
        return await this.transactionManager.run(async () => {
            await this.userRepository.lockUserAuthTokens(userId);
            const version = await this.userRepository.changePassword(userId, currentPasswordHash, newPasswordHash);
            if (version == null) return null;
            await this.passwordResetTokenRepository.deleteTokensByUserId(userId);
            return version;
        });
    }


    async getLoginMethods(userId: number): Promise<LoginMethodsView> {
        const user = await this.userRepository.getUserById(userId);
        return {
            Google: user?.google_id != null,
            Apple: user?.apple_id != null,
            Password: user?.password != null,
        };
    }

    async areSignupsOpen(enabledByConfig: boolean): Promise<boolean> {
        if (enabledByConfig) {
            return true;
        }

        return !(await this.userRepository.hasAnyUser());
    }

    async createUser(input: RegisterUserInput, signupsEnabledByConfig: boolean): Promise<number> {
        // Clients detect the device zone automatically. A newer device zone
        // may be unknown to the server, so keep signup open and let users
        // adjust the saved zone after signing in.
        const requestedTimezone = parseBoundedString(input.timezone, {
            minLength: 1,
            maxLength: VARCHAR_MAX_LENGTH,
            trim: true,
        });
        const matchedTimezone = requestedTimezone != null
            ? await this.timezoneRepository.getTimezoneByName(requestedTimezone)
            : null;
        const timezone = matchedTimezone ?? await this.timezoneRepository.getTimezoneByName(DEFAULT_TIMEZONE_NAME);

        if (timezone == null) {
            throw new Error(
                `Cannot create an account: the time_zones table has no "${DEFAULT_TIMEZONE_NAME}" row. The database is not seeded.`,
            );
        }

        const userTimezoneId = timezone.id;

        const normalizedEmail = normalizeEmail(input.email);

        // The user, their settings, and their default dashboard are dependent
        // writes — commit them together or not at all.
        return await this.transactionManager.run(async () => {
            // With signups switched off, only the first account gets in. The
            // lock makes "no account yet" and this insert one atomic step:
            // a second request blocks until the first commits, then finds
            // the table no longer empty. Checked here rather than before the
            // transaction because password hashing and the CAPTCHA
            // round-trip sit between an early check and the insert.
            if (!signupsEnabledByConfig) {
                await this.userRepository.lockFirstAccountGate();

                if (await this.userRepository.hasAnyUser()) {
                    throw new SignupsClosedError();
                }
            }

            // Until the follow-up case-insensitive unique index exists, check
            // for an existing legacy mixed-case/padded row before inserting a
            // canonicalized duplicate.
            if (await this.userRepository.getUserByEmail(normalizedEmail) != null) {
                throw new UserIdentityConflictError();
            }

            const userId = await this.userRepository.createUser({
                username: input.username,
                email: normalizedEmail,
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

            // A baseline covers backdated entries too, not just the signup day.
            await this.timezoneRepository.createTimezoneHistory({
                user_id: userId,
                timezone_id: userTimezoneId,
                changed_at: 0,
                changed_by: "signup",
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

    private loginOutcome(user: RepositoryUser): Extract<GoogleLoginOutcome, { Status: "ok" }> {
        return {
            Status: "ok",
            UserId: user.id,
            Username: user.username,
            Email: user.email,
            EmailVerified: user.email_verified,
            SessionVersion: user.session_version,
        };
    }

    async tryLinkGoogleAccount(
        userId: number,
        identity: Pick<GoogleIdentity, "GoogleUserId" | "Email" | "EmailVerified">,
        sessionVersion: number,
    ): Promise<ProviderLinkOutcome> {
        const normalizedEmail = normalizeEmail(identity.Email);
        const matchingUsers = identity.EmailVerified && normalizedEmail.length > 0
            ? await this.userRepository.getUsersByEmailOrGoogleId(normalizedEmail, identity.GoogleUserId)
            : [await this.userRepository.getUserByGoogleId(identity.GoogleUserId)].filter((user) => user != null);

        if (matchingUsers.some((user) => user.id !== userId)) {
            return "conflict";
        }

        const currentUser = await this.userRepository.getUserById(userId);
        if (currentUser == null || (currentUser.google_id != null && currentUser.google_id !== identity.GoogleUserId)) {
            return "conflict";
        }

        if (currentUser.google_id === identity.GoogleUserId) {
            return "linked";
        }

        const claimed = await this.userRepository.tryClaimGoogleId(userId, identity.GoogleUserId, undefined, sessionVersion);
        if (claimed) {
            return "linked";
        }

        // A concurrent request from this same account may have won the claim.
        // Treat the desired final state as success, but never accept another
        // account's claim.
        const racedUser = await this.userRepository.getUserByGoogleId(identity.GoogleUserId);
        return racedUser?.id === userId ? "linked" : "conflict";
    }

    async unlinkGoogleAccount(userId: number): Promise<ProviderUnlinkOutcome> {
        if (await this.userRepository.unlinkGoogleIdIfOtherMethodExists(userId)) {
            return "unlinked";
        }
        const user = await this.userRepository.getUserById(userId);
        if (user == null) return "not_found";
        return user.google_id == null ? "already_unlinked" : "only_method";
    }

    async unlinkAppleAccount(userId: number): Promise<ProviderUnlinkOutcome> {
        const tokens = await this.transactionManager.run(async () => {
            await this.userRepository.lockUserAuthTokens(userId);
            if (!await this.userRepository.unlinkAppleIdIfOtherMethodExists(userId)) return null;
            return await this.appleTokenService.takeTokens(userId);
        });
        if (tokens !== null) {
            // Now rather than when the account is deleted: by then the token
            // could belong to an Apple ID that signs in to another account.
            await this.appleTokenService.revokeTokens(tokens);
            return "unlinked";
        }
        const user = await this.userRepository.getUserById(userId);
        if (user == null) return "not_found";
        return user.apple_id == null ? "already_unlinked" : "only_method";
    }

    async tryLinkAppleAccount(userId: number, identity: AppleIdentity, sessionVersion: number): Promise<ProviderLinkOutcome> {
        const normalizedEmail = normalizeEmail(identity.Email);
        const matchingUsers = identity.EmailVerified && normalizedEmail.length > 0
            ? await this.userRepository.getUsersByEmailOrAppleId(normalizedEmail, identity.AppleUserId)
            : [await this.userRepository.getUserByAppleId(identity.AppleUserId)].filter((user) => user != null);

        if (matchingUsers.some((user) => user.id !== userId)) {
            return "conflict";
        }

        const currentUser = await this.userRepository.getUserById(userId);
        if (currentUser == null || (currentUser.apple_id != null && currentUser.apple_id !== identity.AppleUserId)) {
            return "conflict";
        }

        if (currentUser.apple_id === identity.AppleUserId) {
            return "linked";
        }

        const claimed = await this.userRepository.tryClaimAppleId(userId, identity.AppleUserId, undefined, sessionVersion);
        if (claimed) {
            return "linked";
        }

        const racedUser = await this.userRepository.getUserByAppleId(identity.AppleUserId);
        return racedUser?.id === userId ? "linked" : "conflict";
    }

    async findOrCreateGoogleUser(
        identity: GoogleIdentity,
        timezone: string | undefined,
        signupsEnabledByConfig: boolean,
    ): Promise<GoogleLoginOutcome> {
        const normalizedEmail = normalizeEmail(identity.Email);
        const existingUsers = await this.userRepository.getUsersByEmailOrGoogleId(
            normalizedEmail,
            identity.GoogleUserId,
        );
        const providerUser = existingUsers.find((user) => user.google_id === identity.GoogleUserId);

        // Once linked, the stable provider id is authoritative. The email on a
        // provider account may legitimately change after the initial link.
        if (providerUser != null) {
            return this.loginOutcome(providerUser);
        }

        const emailMatches = normalizedEmail.length > 0
            ? existingUsers.filter((user) => sameEmail(user.email, normalizedEmail))
            : [];
        // If legacy rows collide by case/whitespace and none is linked yet,
        // refuse to guess which account should receive the provider identity.
        if (emailMatches.length > 1) {
            return { Status: "identity_conflict" };
        }
        const emailUser = emailMatches[0];
        if (emailUser != null) {
            // Never merge an unverified provider email or replace a different
            // provider identity already linked to the local account.
            if (!identity.EmailVerified || emailUser.google_id != null) {
                return { Status: "identity_conflict" };
            }

            // Nor merge into a local account that never proved it owns the
            // address: anyone can sign up with someone else's email, and the
            // real owner's first provider sign-in would then land in an account
            // whose password the squatter knows. The owner of such an account
            // signs in with the password and links the provider from Settings.
            if (!emailUser.email_verified) {
                return { Status: "unverified_account" };
            }

            // The claim re-checks the address and its verification as it
            // writes, so a concurrent email change cannot slip in between.
            const claimed = await this.userRepository.tryClaimGoogleId(
                emailUser.id,
                identity.GoogleUserId,
                emailUser.email,
            );
            if (claimed) {
                return this.loginOutcome(emailUser);
            }

            const racedUser = await this.userRepository.getUserByGoogleId(identity.GoogleUserId);
            return racedUser?.id === emailUser.id
                ? this.loginOutcome(racedUser)
                : { Status: "identity_conflict" };
        }

        let userId: number;
        try {
            userId = await this.createUser({
                username: identity.Username,
                email: normalizedEmail,
                googleId: identity.GoogleUserId,
                emailVerified: identity.EmailVerified,
                password: undefined,
                timezone,
            }, signupsEnabledByConfig);
        } catch (error) {
            if (!(error instanceof UserIdentityConflictError) && !(error instanceof SignupsClosedError)) {
                throw error;
            }

            // Another callback may have created this provider identity after
            // our initial read — by winning the unique constraint, or by
            // taking an empty instance's first account, which shut the gate
            // on this one. Resolve either race as a normal sign-in; anything
            // else keeps the error it hit, non-enumerating for a conflict.
            const racedUsers = await this.userRepository.getUsersByEmailOrGoogleId(
                normalizedEmail,
                identity.GoogleUserId,
            );
            const racedProviderUser = racedUsers.find((user) => user.google_id === identity.GoogleUserId);
            if (racedProviderUser != null) {
                return this.loginOutcome(racedProviderUser);
            }

            return error instanceof SignupsClosedError
                ? { Status: "signups_disabled" }
                : { Status: "identity_conflict" };
        }

        return {
            Status: "ok",
            UserId: userId,
            Username: identity.Username,
            Email: normalizedEmail,
            EmailVerified: identity.EmailVerified,
            // A new account starts at the column's default.
            SessionVersion: 0,
        };
    }

    async findOrCreateAppleUser(
        identity: AppleIdentity,
        fullName: string | undefined,
        timezone: unknown,
        signupsEnabledByConfig: boolean,
    ): Promise<AppleLoginOutcome> {
        const rawNormalized = normalizeEmail(identity.Email);
        const normalizedEmail = rawNormalized.length > 0 ? rawNormalized : null;

        // Match by Apple user id first, then by the Apple-verified email — the
        // same implicit email linking the Google flow does. Relay emails won't
        // match an existing account, so the Apple id is persisted on the first
        // email match to keep future logins working.
        const existingUsers = normalizedEmail != null
            ? await this.userRepository.getUsersByEmailOrAppleId(normalizedEmail, identity.AppleUserId)
            : [await this.userRepository.getUserByAppleId(identity.AppleUserId)].filter((user) => user != null);

        const providerUser = existingUsers.find((user) => user.apple_id === identity.AppleUserId);
        if (providerUser != null) {
            return this.loginOutcome(providerUser);
        }

        const emailMatches = normalizedEmail != null
            ? existingUsers.filter((user) => sameEmail(user.email, normalizedEmail))
            : [];
        if (emailMatches.length > 1) {
            return { Status: "identity_conflict" };
        }
        const emailUser = emailMatches[0];
        if (emailUser != null) {
            if (!identity.EmailVerified || emailUser.apple_id != null) {
                return { Status: "identity_conflict" };
            }

            // The same rule as the Google flow: never merge into an account
            // whose own address is unverified.
            if (!emailUser.email_verified) {
                return { Status: "unverified_account" };
            }

            const claimed = await this.userRepository.tryClaimAppleId(
                emailUser.id,
                identity.AppleUserId,
                emailUser.email,
            );
            if (claimed) {
                return this.loginOutcome(emailUser);
            }

            const racedUser = await this.userRepository.getUserByAppleId(identity.AppleUserId);
            return racedUser?.id === emailUser.id
                ? this.loginOutcome(racedUser)
                : { Status: "identity_conflict" };
        }

        if (normalizedEmail == null) {
            // Apple omits the email claim in rare cases (e.g. a stale
            // authorization); without it there is no account to create.
            return { Status: "email_missing" };
        }

        // Apple only sends the name on first authorization; fall back to the
        // email's local part (which for relay addresses is an opaque handle).
        const providedName = parseBoundedString(fullName, { minLength: 1, maxLength: VARCHAR_MAX_LENGTH, trim: true });
        const username = providedName ?? normalizedEmail.split("@")[0]!;

        let userId: number;
        try {
            userId = await this.createUser({
                username: username,
                email: normalizedEmail,
                appleId: identity.AppleUserId,
                emailVerified: identity.EmailVerified,
                password: undefined,
                timezone: timezone,
            }, signupsEnabledByConfig);
        } catch (error) {
            if (!(error instanceof UserIdentityConflictError) && !(error instanceof SignupsClosedError)) {
                throw error;
            }

            // The same two races as the Google flow above.
            const racedUsers = await this.userRepository.getUsersByEmailOrAppleId(
                normalizedEmail,
                identity.AppleUserId,
            );
            const racedProviderUser = racedUsers.find((user) => user.apple_id === identity.AppleUserId);
            if (racedProviderUser != null) {
                return this.loginOutcome(racedProviderUser);
            }

            return error instanceof SignupsClosedError
                ? { Status: "signups_disabled" }
                : { Status: "identity_conflict" };
        }

        return {
            Status: "ok",
            UserId: userId,
            Username: username,
            Email: normalizedEmail,
            EmailVerified: identity.EmailVerified,
            // A new account starts at the column's default.
            SessionVersion: 0,
        };
    }

    async deleteAccount(userId: number, options?: DeleteAccountOptions): Promise<AccountDeletionOutcome> {
        // Deleting the account does not tell the billing provider anything, so
        // a subscription it will charge again would go on billing a customer
        // who no longer exists here. The customer cancels first. The provider
        // itself is asked, because what the webhooks stored can miss a payment
        // made a moment ago or a second subscription (#133). When it can't
        // answer, the deletion waits: trying again costs a few minutes, while
        // a charge with no account behind it has nobody here to stop it.
        const clearance = await this.billingService.clearForDeletion(userId);
        if (clearance.Status === "still_billing") throw new AccountStillSubscribedError();
        if (clearance.Status === "unconfirmed") throw new AccountBillingUnconfirmedError();

        // Every row the user owns must disappear together — one transaction,
        // deleting children before their parents to satisfy FK constraints.
        const deleted = await this.transactionManager.run(async () => {
            // The account's cache lock, then its settings row: the order every
            // scoring write, zone change and day-cache refresh takes them in,
            // so a delete racing one of them waits for it instead of
            // deadlocking over the rows both touch.
            await this.dayRecordRepository.lockUserCache(userId);
            await this.settingsRepository.getSettingsByUserIdForUpdate(userId);
            // Then the running timer's row before its tags, the order every
            // timer write takes them in.
            await this.flowRepository.getCurrentFlowForUpdate(userId);
            // Serialize with concurrent email changes and token issuance before
            // checking deletion proof or wiping any rows.
            await this.userRepository.lockUserAuthTokens(userId);
            // And with a dashboard save, which replaces the layout under this
            // lock. Without it a save that inserted its widgets while this
            // transaction ran would hold rows this delete cannot see, and the
            // user row's delete below would fail on their foreign key.
            await this.dashboardWidgetRepository.lockUserDashboard(userId);
            // Likewise a synced-trigger create, which inserts under this lock.
            await this.browserTriggerRepository.lockUserTriggers(userId);

            if (options?.deletionToken !== undefined) {
                const token = typeof options.deletionToken === "string" ? options.deletionToken.trim() : "";
                const record = token.length > 0
                    ? await this.accountDeletionTokenRepository.getTokenByToken(token)
                    : null;
                const now = Math.floor(Date.now() / 1000);
                if (record == null || record.user_id !== userId || record.expires_at <= now) {
                    throw new InvalidAccountDeletionTokenError();
                }
            }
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
            await this.emailChangeRequestRepository.deleteRequestsByUserId(userId);
            await this.dashboardWidgetRepository.deleteWidgetsByUserId(userId);
            await this.browserTriggerRepository.deleteTriggersByUserId(userId);
            await this.clientAuthorizationCodeRepository.deleteCodesByUserId(userId);
            await this.oauthRepository.deleteAllByUserId(userId);
            const appleTokens = await this.appleTokenService.takeTokens(userId);
            // The violation log is not linked to `users`, so nothing cascades
            // to it: its rows that name this account (by id or by email) go
            // here, with the account, as the privacy policy says. The email
            // is read under the auth-token lock taken above, so an email
            // change cannot move it in between.
            const user = await this.userRepository.getUserById(userId);
            if (user != null) {
                await this.rateLimitService.deleteAccountViolations(userId, user.email);
            }
            // A checkout opened, or a webhook applied, since the provider was
            // asked. Last, because it locks the user row, which comes after
            // every other per-account lock.
            if (!(await this.billingService.isClearanceCurrent(userId, clearance.Snapshot))) {
                throw new AccountBillingUnconfirmedError();
            }
            await this.userRepository.deleteUserById(userId);
            return { email: user?.email ?? null, appleLinked: user?.apple_id != null, appleTokens };
        }, userId);

        // The limiters' counters live outside the transaction (the limiter
        // has its own connection), so they are cleared once the account is
        // really gone. Never throws.
        if (deleted.email !== null) {
            await this.rateLimitService.clearAccountLimits(userId, deleted.email);
        }

        // Last, so that nothing Apple answers, or fails to, can keep the
        // account from being deleted. What could not be revoked, or was never
        // stored, is left for the person to remove from their Apple Account.
        const appleRevoked = await this.appleTokenService.revokeTokens(deleted.appleTokens);

        return { AppleAccessRemains: deleted.appleLinked && !appleRevoked };
    }
}
