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

export const EMAIL_CHANGE_NEEDS_PASSWORD = "Enter your current password to change your email address";
export const EMAIL_CHANGE_NEEDS_RECENT_SIGN_IN =
    "To change the email of an account without a password, sign out, sign in again, and change it within 10 minutes";
export const ACCOUNT_CHANGED_WHILE_SAVING =
    "Your email or password changed while these settings were being saved. Reload the page and try again";

/** Thrown inside the save transaction to roll it back when the account moved under it. */
class AccountChangedWhileSavingError extends Error {}

interface SettingsServiceDependencies {
  settingsRepository: ISettingsRepository;
  userRepository: IUserRepository;
  timezoneRepository: ITimezoneRepository;
  emailVerificationTokenRepository: IEmailVerificationTokenRepository;
  transactionManager: ITransactionManager;
}

export class SettingsService implements ISettingsService {

    private settingsRepository: ISettingsRepository;
    private userRepository: IUserRepository;
    private timezoneRepository: ITimezoneRepository;
    private emailVerificationTokenRepository: IEmailVerificationTokenRepository;
    private transactionManager: ITransactionManager;

    constructor({
        settingsRepository,
        userRepository,
        timezoneRepository,
        emailVerificationTokenRepository,
        transactionManager,
    }: SettingsServiceDependencies) {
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

    async updateUserSettings(
        currentUser: SettingsUser,
        input: UpdateSettingsInput,
        credentials: SettingsCredentials,
    ): Promise<SettingsUpdateResult> {
        if (typeof input.email !== "string" || input.email.trim().length === 0) {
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
        const emailChanging = account.email.trim() !== email;
        if (emailChanging) {
            const refusal = this.emailChangeRefusal(account, credentials);
            if (refusal != null) {
                return { Success: false, Message: refusal, MarkEmailVerified: false };
            }
        }

        const previousSettings = await this.settingsRepository.getSettingsByUserId(currentUser.id);

        // What the decision above rested on. The profile write goes through
        // only while the account still has it: the email it read (another
        // save may change it meanwhile, and writing this one's copy back would
        // undo that change without the proof it needed) and, for an email
        // change, the password that was checked (a reset in between voids it).
        const expected = { email: account.email, passwordHash: emailChanging ? account.password : undefined };

        let markEmailVerified = false;
        try {
            await this.transactionManager.run(async () => {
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

                // The address and its verification are written only when the
                // address changes. Otherwise both stay as stored: writing back
                // the flag this save read could restore a verification that an
                // email change away and back cleared in the meantime.
                const saved = await this.userRepository.updateUserProfile(
                    currentUser.id,
                    emailChanging
                        ? { username: input.username, email: email, email_verified: false }
                        : { username: input.username },
                    expected,
                );
                if (saved == null) throw new AccountChangedWhileSavingError();
                markEmailVerified = saved.email_verified;

                if (previousSettings != null && previousSettings.timezone_id !== input.timeZoneId) {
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
            throw error;
        }

        return { Success: true, Message: "Settings updated", MarkEmailVerified: markEmailVerified };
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
        const recent = signedInAt != null && Date.now() - signedInAt <= RECENT_SIGN_IN_MS;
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
        const timezone = await this.timezoneRepository.getTimezoneByName(timezoneName);
        if (timezone == null) {
            return { Success: false, Message: `Unknown timezone: ${timezoneName}` };
        }

        const previousSettings = await this.settingsRepository.getSettingsByUserId(userId);

        // Update the saved timezone and record the change together so they commit or roll back as one.
        await this.transactionManager.run(async () => {
            await this.settingsRepository.updateSettings(userId, { timezone_id: timezone.id });

            if (previousSettings != null && previousSettings.timezone_id !== timezone.id) {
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
}
