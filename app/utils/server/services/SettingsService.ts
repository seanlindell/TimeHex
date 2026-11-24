import type { DayCacheService } from "./DayCacheService";
import type { IDayRecordRepository } from "../repositories/interfaces/IDayRecordRepository";
import type { SettingsView } from "~~/shared/types/view/SettingsView";
import type { UserTimezoneView } from "~~/shared/types/view/UserTimezoneView";
import type {
    ISettingsService,
    UpdateSettingsInput,
    SettingsUser,
    SettingsCredentials,
    SettingsUpdateResult,
    TimezoneUpdateResult,
} from "./interfaces/ISettingsService";
import type { ISettingsRepository } from "../repositories/interfaces/ISettingsRepository";
import type { IUserRepository } from "../repositories/interfaces/IUserRepository";
import type { ITimezoneRepository } from "../repositories/interfaces/ITimezoneRepository";
import type { IEmailVerificationTokenRepository } from "../repositories/interfaces/IEmailVerificationTokenRepository";
import type { ITransactionManager } from "../interfaces/ITransactionManager";
import type { User as RepositoryUser } from "~~/shared/types/repository/User";
import { isDayCompletionStyle } from "~~/shared/utils/dayCompletionStyle";

/**
 * How recently a browser session must have signed in to change the email of
 * an account that has no password (Google or Apple only), which has nothing
 * else to re-enter.
 */
export const RECENT_SIGN_IN_MS = 10 * 60 * 1000;

/**
 * How far in the future a sign-in time may be and still count, for a server
 * whose clock is a little behind the one that signed the session in. Beyond
 * that the time is not believed, so the window can never stretch by more.
 */
export const SIGN_IN_CLOCK_SKEW_MS = 30 * 1000;

export const EMAIL_CHANGE_NEEDS_PASSWORD = "Enter your current password to change your email address";
// States the requirement only. Whether signing out and back in is safe
// depends on which sign-in providers this server has enabled, which the
// settings page knows and words its own advice by; an account whose provider
// is off must not be told to sign out.
export const EMAIL_CHANGE_NEEDS_RECENT_SIGN_IN =
    "Changing the email of an account without a password needs a sign-in from the last 10 minutes";
export const ACCOUNT_CHANGED_WHILE_SAVING =
    "Your email or password changed while these settings were being saved. Reload the page and try again";

/** Thrown inside the save transaction to roll it back when the account moved under it. */
class AccountChangedWhileSavingError extends Error {}

/** Thrown inside the save transaction when another account took the address after the availability check. */
class EmailTakenWhileSavingError extends Error {}

interface SettingsServiceDependencies {
  dayCacheService: DayCacheService;
  dayRecordRepository: IDayRecordRepository;
  settingsRepository: ISettingsRepository;
  userRepository: IUserRepository;
  timezoneRepository: ITimezoneRepository;
  emailVerificationTokenRepository: IEmailVerificationTokenRepository;
  transactionManager: ITransactionManager;
}

export class SettingsService implements ISettingsService {
    private dayCacheService: DayCacheService;
    private dayRecordRepository: IDayRecordRepository;

    private settingsRepository: ISettingsRepository;
    private userRepository: IUserRepository;
    private timezoneRepository: ITimezoneRepository;
    private emailVerificationTokenRepository: IEmailVerificationTokenRepository;
    private transactionManager: ITransactionManager;

    constructor({
        dayCacheService,
        dayRecordRepository,
        settingsRepository,
        userRepository,
        timezoneRepository,
        emailVerificationTokenRepository,
        transactionManager,
    }: SettingsServiceDependencies) {
        this.dayCacheService = dayCacheService;
        this.dayRecordRepository = dayRecordRepository;
        this.settingsRepository = settingsRepository;
        this.userRepository = userRepository;
        this.timezoneRepository = timezoneRepository;
        this.emailVerificationTokenRepository = emailVerificationTokenRepository;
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

    // A save can change the zone or the scoring method, so it runs under the
    // account's cache lock and clears the whole day cache (`mutate`).
    async updateUserSettings(
        currentUser: SettingsUser,
        input: UpdateSettingsInput,
        credentials: SettingsCredentials,
    ): Promise<SettingsUpdateResult> {
        return await this.dayCacheService.mutate(currentUser.id, async () => this.updateUserSettingsLocked(currentUser, input, credentials));
    }

    private async updateUserSettingsLocked(
        currentUser: SettingsUser,
        input: UpdateSettingsInput,
        credentials: SettingsCredentials,
    ): Promise<SettingsUpdateResult> {
        if (typeof input.email !== "string") {
            return { Success: false, Message: "Email is required", MarkEmailVerified: false };
        }
        const email = input.email.trim();

        const existingEmailUsers = await this.userRepository.getOtherUserByEmail(input.email, currentUser.id);
        if (existingEmailUsers.length > 0) {
            return { Success: false, Message: "Email already in use", MarkEmailVerified: false };
        }

        const dayCompletionStyle = input.dayCompletionStyle;
        if (dayCompletionStyle !== undefined && !isDayCompletionStyle(dayCompletionStyle)) {
            return { Success: false, Message: "Unknown day completion style", MarkEmailVerified: false };
        }

        // The stored row, not the caller's copy: a session cookie keeps the
        // email it was sealed with, and an API key's copy is only as fresh as
        // its lookup.
        const account = await this.userRepository.getUserById(currentUser.id);
        if (account == null) {
            return { Success: false, Message: "Account not found", MarkEmailVerified: false };
        }

        // Trimmed on both sides: signup once stored addresses as typed, so a
        // stored value with surrounding spaces is still the same address.
        // Blank may not replace an address, but an account an earlier release
        // let save a blank one keeps saving its other settings.
        if (email.length === 0 && account.email.trim().length !== 0) {
            return { Success: false, Message: "Email is required", MarkEmailVerified: false };
        }

        const emailChanging = account.email.trim() !== email;
        if (emailChanging) {
            const refusal = this.emailChangeRefusal(account, credentials);
            if (refusal != null) {
                return { Success: false, Message: refusal, MarkEmailVerified: false };
            }
        }

        // The profile is written only while the account is still what the
        // decision above was made from: the email it read (another save may
        // change it meanwhile, and this one would otherwise act on a stale
        // copy) and, for an email change, the password it checked (a reset in
        // between voids that proof). Checked against the row locked inside
        // the transaction, in code, so the hash never becomes a query
        // parameter that an error message could carry into the logs.
        let markEmailVerified = false;
        let stored: { username: string; email: string } | null = null;
        try {
            await this.transactionManager.run(async () => {
                // The previous timezone, read under the row lock: a save that
                // overlaps another must see what that one committed, or a
                // revert of its change goes unrecorded in the history.
                const previousSettings = await this.settingsRepository.getSettingsByUserIdForUpdate(currentUser.id);
                await this.settingsRepository.updateSettings(currentUser.id, {
                    timezone_id: input.timeZoneId,
                    entry_fill_type: input.entryFillType,
                    goal_percentage_calculation_type: input.percentageCalculationType,
                    day_completion_style: dayCompletionStyle,
                });

                // A verification link attests to the address it was sent to;
                // once the address changes, none still in flight may be used.
                // Tokens before the user row: the order verification and
                // account deletion take them in, so none of the three can
                // wait on another in a cycle.
                if (emailChanging) {
                    await this.emailVerificationTokenRepository.deleteTokensByUserId(currentUser.id);
                }

                const locked = await this.userRepository.getUserByIdForUpdate(currentUser.id);
                if (
                    locked == null
                    || locked.email !== account.email
                    || (emailChanging && locked.password !== account.password)
                ) {
                    throw new AccountChangedWhileSavingError();
                }

                // Only what this save changes. The address and its
                // verification are written only on a real change: writing back
                // the flag this save read could restore a verification an email
                // change away and back cleared meanwhile. A stored address that
                // differs only by surrounding spaces is saved trimmed, its
                // verification untouched, so the session and the row agree.
                const fields: Partial<Pick<RepositoryUser, "username" | "email" | "email_verified">> = {};
                if (typeof input.username === "string") fields.username = input.username;
                if (emailChanging) {
                    fields.email = email;
                    fields.email_verified = false;
                } else if (locked.email !== email) {
                    fields.email = email;
                }

                if (Object.keys(fields).length > 0) {
                    const written = await this.userRepository.updateUserProfile(currentUser.id, fields);
                    if (written === "email_taken") throw new EmailTakenWhileSavingError();
                }
                markEmailVerified = emailChanging ? false : locked.email_verified;
                stored = { username: fields.username ?? locked.username, email: fields.email ?? locked.email };

                if (previousSettings != null && previousSettings.timezone_id !== input.timeZoneId) {
                    await this.clearTimezoneCache(currentUser.id);
                    await this.ensureBaseline(currentUser.id, previousSettings.timezone_id);
                    await this.timezoneRepository.createTimezoneHistory({
                        user_id: currentUser.id,
                        timezone_id: input.timeZoneId,
                        changed_at: Math.floor(Date.now() / 1000),
                        changed_by: currentUser.username,
                    });
                }
            });
        } catch (error) {
            if (error instanceof AccountChangedWhileSavingError) {
                return { Success: false, Message: ACCOUNT_CHANGED_WHILE_SAVING, MarkEmailVerified: false };
            }
            if (error instanceof EmailTakenWhileSavingError) {
                return { Success: false, Message: "Email already in use", MarkEmailVerified: false };
            }
            throw error;
        }

        const saved = stored as { username: string; email: string } | null;
        return {
            Success: true,
            Message: "Settings updated",
            MarkEmailVerified: markEmailVerified,
            Username: saved?.username ?? null,
            Email: saved?.email ?? null,
        };
    }

    /**
     * Why an email change is refused, or null when the request proved enough.
     * The email is where password resets and the account-deletion code go, so
     * changing it is taking the account: an API key or an old session alone
     * must not be able to. An account with a password re-enters it (from a
     * browser or with a key); one without has nothing to re-enter, so it needs
     * a browser session that signed in moments ago.
     */
    private emailChangeRefusal(account: RepositoryUser, credentials: SettingsCredentials): string | null {
        if (account.password != null) {
            return credentials.VerifiedPasswordHash === account.password ? null : EMAIL_CHANGE_NEEDS_PASSWORD;
        }

        const signedInAt = credentials.BrowserSignedInAt;
        const elapsed = signedInAt == null ? null : Date.now() - signedInAt;
        const recent = elapsed != null && elapsed >= -SIGN_IN_CLOCK_SKEW_MS && elapsed <= RECENT_SIGN_IN_MS;
        return recent ? null : EMAIL_CHANGE_NEEDS_RECENT_SIGN_IN;
    }

    async isEmailChange(userId: number, email: unknown): Promise<boolean> {
        if (typeof email !== "string") return false;
        const account = await this.userRepository.getUserById(userId);
        return account != null && account.email.trim() !== email.trim();
    }

    async getUserTimezone(userId: number): Promise<UserTimezoneView | null> {
        const timezone = await this.settingsRepository.getUserTimezone(userId);
        if (timezone == null) return null;

        return {
            TimezoneId: timezone.timezoneId,
            TimezoneName: timezone.timezoneName,
        };
    }

    async updateTimezoneByName(userId: number, username: string, timezoneName: string): Promise<TimezoneUpdateResult> {
        return await this.dayCacheService.mutate(userId, async () => this.updateTimezoneByNameLocked(userId, username, timezoneName));
    }

    private async updateTimezoneByNameLocked(userId: number, username: string, timezoneName: string): Promise<TimezoneUpdateResult> {
        const timezone = await this.timezoneRepository.getTimezoneByName(timezoneName);
        if (timezone == null) {
            return { Success: false, Message: `Unknown timezone: ${timezoneName}` };
        }

        // Update the saved timezone and record the change together so they
        // commit or roll back as one, deciding from the previous timezone read
        // under the row lock (see `updateUserSettings`).
        await this.transactionManager.run(async () => {
            const previousSettings = await this.settingsRepository.getSettingsByUserIdForUpdate(userId);
            await this.settingsRepository.updateSettings(userId, { timezone_id: timezone.id });

            if (previousSettings != null && previousSettings.timezone_id !== timezone.id) {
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

    private async ensureBaseline(userId: number, timezoneId: number): Promise<void> {
        if ((await this.timezoneRepository.getTimezoneHistory(userId)).length === 0) {
            await this.timezoneRepository.createTimezoneHistory({
                user_id: userId,
                timezone_id: timezoneId,
                changed_at: 0,
                changed_by: "baseline",
            });
        }
    }
}
