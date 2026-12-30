import type { DayCacheService } from "./DayCacheService";
import type { SettingsView } from "~~/shared/types/view/SettingsView";
import type { UserTimezoneView } from "~~/shared/types/view/UserTimezoneView";
import type {
    ISettingsService,
    UpdateSettingsInput,
    SettingsUser,
    SettingsCredentials,
    SettingsUpdateResult,
    SettingsUpdateOptions,
    PendingEmailChange,
    TimezoneUpdateResult,
} from "./interfaces/ISettingsService";
import type { ISettingsRepository } from "../repositories/interfaces/ISettingsRepository";
import type { IUserRepository } from "../repositories/interfaces/IUserRepository";
import type { ITimezoneRepository } from "../repositories/interfaces/ITimezoneRepository";
import type { IEmailVerificationTokenRepository } from "../repositories/interfaces/IEmailVerificationTokenRepository";
import type { IPasswordResetTokenRepository } from "../repositories/interfaces/IPasswordResetTokenRepository";
import type { IAccountDeletionTokenRepository } from "../repositories/interfaces/IAccountDeletionTokenRepository";
import type { IEmailChangeRequestRepository } from "../repositories/interfaces/IEmailChangeRequestRepository";
import type { User as RepositoryUser } from "~~/shared/types/repository/User";
import { isClockFormat } from "~~/shared/utils/clockFormat";
import { isDayCompletionStyle } from "~~/shared/utils/dayCompletionStyle";
import { DEFAULT_TIMEZONE_NAME } from "./TimezoneService";
import { isForgottenTimerHours } from "~~/shared/utils/forgottenTimer";
import { emailError, normalizeEmail, sameEmail } from "~~/shared/utils/email";
import { sameTimezone } from "~~/shared/utils/timezoneNames";
import { EMAIL_CHANGE_LIFETIME_SECONDS } from "~~/shared/utils/emailChange";
import { parseBoundedString, VARCHAR_MAX_LENGTH } from "~~/shared/utils/inputValidation";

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
export const EMAIL_CHANGE_WRONG_PASSWORD = "Current password is incorrect";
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
  settingsRepository: ISettingsRepository;
  userRepository: IUserRepository;
  timezoneRepository: ITimezoneRepository;
  emailVerificationTokenRepository: IEmailVerificationTokenRepository;
  passwordResetTokenRepository: IPasswordResetTokenRepository;
  accountDeletionTokenRepository: IAccountDeletionTokenRepository;
  emailChangeRequestRepository: IEmailChangeRequestRepository;
}

export class SettingsService implements ISettingsService {
    private dayCacheService: DayCacheService;

    private settingsRepository: ISettingsRepository;
    private userRepository: IUserRepository;
    private timezoneRepository: ITimezoneRepository;
    private emailVerificationTokenRepository: IEmailVerificationTokenRepository;
    private passwordResetTokenRepository: IPasswordResetTokenRepository;
    private accountDeletionTokenRepository: IAccountDeletionTokenRepository;
    private emailChangeRequestRepository: IEmailChangeRequestRepository;

    constructor({
        dayCacheService,
        settingsRepository,
        userRepository,
        timezoneRepository,
        emailVerificationTokenRepository,
        passwordResetTokenRepository,
        accountDeletionTokenRepository,
        emailChangeRequestRepository,
    }: SettingsServiceDependencies) {
        this.dayCacheService = dayCacheService;
        this.settingsRepository = settingsRepository;
        this.userRepository = userRepository;
        this.timezoneRepository = timezoneRepository;
        this.emailVerificationTokenRepository = emailVerificationTokenRepository;
        this.passwordResetTokenRepository = passwordResetTokenRepository;
        this.accountDeletionTokenRepository = accountDeletionTokenRepository;
        this.emailChangeRequestRepository = emailChangeRequestRepository;
    }

    async getUserSettings(userId: number): Promise<SettingsView | null> {
        const settings = await this.settingsRepository.getUserSettingsView(userId);
        if (settings == null) return null;

        // Only a request whose link is live: an expired one changes nothing
        // and is swept by the next confirmation.
        const pending = await this.emailChangeRequestRepository.getActiveRequestByUserId(userId);
        const pendingLive = pending != null && pending.expires_at > Math.floor(Date.now() / 1000);

        return {
            Username: settings.username ?? "",
            Email: settings.email ?? "",
            EmailVerified: settings.emailVerified ?? false,
            TimezoneId: settings.timezone_id,
            EntryFillType: settings.entry_fill_type,
            GoalPercentageCalculationType: settings.goal_percentage_calculation_type,
            DayCompletionStyle: settings.day_completion_style,
            ForgottenTimerHours: settings.forgotten_timer_hours,
            ClockFormat: settings.clock_format,
            PendingEmail: pendingLive ? pending.new_email : null,
            PendingEmailExpiresAt: pendingLive ? pending.expires_at : null,
        };
    }

    async cancelEmailChange(userId: number): Promise<boolean> {
        return await this.emailChangeRequestRepository.deleteRequestsByUserId(userId);
    }

    // Read, write and invalidate under the same account cache lock.
    async updateUserSettings(
        currentUser: SettingsUser,
        input: UpdateSettingsInput,
        credentials: SettingsCredentials,
        options: SettingsUpdateOptions = { HoldEmailChange: true },
    ): Promise<SettingsUpdateResult> {
        // The refusals below are thrown inside the save and caught out here,
        // past the cache lock's transaction,
        // so a refused save rolls back every write it made.
        try {
            return await this.dayCacheService.read(currentUser.id, async () => this.updateUserSettingsLocked(currentUser, input, credentials, options));
        } catch (error) {
            if (error instanceof AccountChangedWhileSavingError) {
                return { Success: false, Message: ACCOUNT_CHANGED_WHILE_SAVING, MarkEmailVerified: false };
            }
            if (error instanceof EmailTakenWhileSavingError) {
                return { Success: false, Message: "Email already in use", MarkEmailVerified: false };
            }
            throw error;
        }
    }

    private async updateUserSettingsLocked(
        currentUser: SettingsUser,
        input: UpdateSettingsInput,
        credentials: SettingsCredentials,
        options: SettingsUpdateOptions,
    ): Promise<SettingsUpdateResult> {
        const refused = (Message: string): SettingsUpdateResult => ({ Success: false, Message, MarkEmailVerified: false });
        const partial = input.partial === true;
        const { username, entryFillType, percentageCalculationType } = input;
        if (username !== undefined && (typeof username !== "string" || !username.trim() || [...username].length > 255 || username.includes("\0"))) {
            return refused("Username must contain 1–255 characters");
        }
        if ((!partial || entryFillType !== undefined) && entryFillType !== "end_time" && entryFillType !== "start_time" && entryFillType !== "split_time") {
            return refused("Unknown entry day ownership");
        }
        if (percentageCalculationType !== undefined && percentageCalculationType !== "weight_per_goal" && percentageCalculationType !== "weight_per_minute") {
            return refused("Unknown percentage calculation type");
        }

        let timezoneId: number | undefined;
        if (!partial || input.timeZoneId !== undefined) {
            // Some existing clients serialize numeric IDs as strings.
            const suppliedId = input.timeZoneId;
            const id = typeof suppliedId === "string" && /^\d+$/.test(suppliedId) ? Number(suppliedId) : suppliedId;
            if (typeof id !== "number" || !Number.isInteger(id) || id < 1 || id > 2_147_483_647) {
                return refused("Unknown timezone");
            }
            timezoneId = id;
        }

        const suppliedEmail = input.email;
        if (!partial && suppliedEmail === undefined) {
            return refused("Email is required");
        }
        if (suppliedEmail !== undefined && typeof suppliedEmail !== "string") {
            return refused(suppliedEmail === null ? "Email is required" : "Enter a valid email address");
        }
        const email = suppliedEmail !== undefined ? normalizeEmail(suppliedEmail) : undefined;

        const dayCompletionStyle = input.dayCompletionStyle;
        if (dayCompletionStyle !== undefined && !isDayCompletionStyle(dayCompletionStyle)) {
            return { Success: false, Message: "Unknown day completion style", MarkEmailVerified: false };
        }

        const forgottenTimerHours = input.forgottenTimerHours;
        if (forgottenTimerHours !== undefined && !isForgottenTimerHours(forgottenTimerHours)) {
            return { Success: false, Message: "Timer reminder must be off (0) or 1–24 whole hours", MarkEmailVerified: false };
        }

        const clockFormat = input.clockFormat;
        if (clockFormat !== undefined && !isClockFormat(clockFormat)) {
            return refused("Unknown clock format");
        }

        // The stored row, not the caller's copy: a session cookie keeps the
        // email it was sealed with, and an API key's copy is only as fresh as
        // its lookup.
        const account = await this.userRepository.getUserById(currentUser.id);
        if (account == null) {
            return { Success: false, Message: "Account not found", MarkEmailVerified: false };
        }

        // Normalized on both sides: signup once stored addresses as typed, so a
        // stored value differing only in surrounding spaces or letter case is
        // still the same mailbox (ACC-9, #284). Blank may not replace an
        // address, but an account an earlier release let save a blank or
        // unvalidated one keeps saving its other settings when unchanged.
        const storedEmail = normalizeEmail(account.email);
        if (email === "" && storedEmail.length !== 0) {
            return { Success: false, Message: "Email is required", MarkEmailVerified: false };
        }

        const emailChanging = email !== undefined && storedEmail !== email;
        if (emailChanging) {
            const validationError = emailError(suppliedEmail);
            if (validationError != null) {
                return refused(validationError);
            }
            if ((await this.userRepository.getOtherUserByEmail(email, currentUser.id)).length > 0) {
                return refused("Email already in use");
            }
            const refusal = this.emailChangeRefusal(account, credentials);
            if (refusal != null) {
                return { Success: false, Message: refusal, MarkEmailVerified: false };
            }
        }

        // A legacy row stored with mixed case or surrounding spaces is
        // canonicalized on save without touching verification — unless another
        // legacy row already collides with it, in which case leave the stored
        // spelling intact so saving other settings still succeeds.
        let canonicalizeLegacyEmail = false;
        if (!emailChanging && email !== undefined && account.email !== email) {
            canonicalizeLegacyEmail = (await this.userRepository.getOtherUserByEmail(email, currentUser.id)).length === 0;
        }

        // The profile is written only while the account is still what the
        // decision above was made from: the email it read (another save may
        // change it meanwhile, and this one would otherwise act on a stale
        // copy) and, for an email change, the password it checked (a reset in
        // between voids that proof). Checked against the row locked inside
        // the transaction, in code, so the hash never becomes a query
        // parameter that an error message could carry into the logs.
        const previousSettings = await this.settingsRepository.getSettingsByUserIdForUpdate(currentUser.id);
        if (previousSettings == null) return refused("Account settings not found");

        const changedTimezoneId = timezoneId !== previousSettings.timezone_id ? timezoneId : undefined;
        if (changedTimezoneId !== undefined && !await this.timezoneRepository.getTimezoneById(changedTimezoneId)) {
            return refused("Unknown timezone");
        }
        const fillChanged = entryFillType !== undefined && entryFillType !== previousSettings.entry_fill_type;
        const calculationChanged = percentageCalculationType !== undefined
            && percentageCalculationType !== previousSettings.goal_percentage_calculation_type;
        const settingsFields = {
            ...(changedTimezoneId !== undefined ? { timezone_id: changedTimezoneId } : {}),
            ...(fillChanged ? { entry_fill_type: entryFillType } : {}),
            ...(calculationChanged ? { goal_percentage_calculation_type: percentageCalculationType } : {}),
            ...(dayCompletionStyle !== undefined && dayCompletionStyle !== previousSettings.day_completion_style
                ? { day_completion_style: dayCompletionStyle } : {}),
            ...(forgottenTimerHours !== undefined && forgottenTimerHours !== previousSettings.forgotten_timer_hours
                ? { forgotten_timer_hours: forgottenTimerHours } : {}),
            ...(clockFormat !== undefined && clockFormat !== previousSettings.clock_format
                ? { clock_format: clockFormat } : {}),
        };
        if (Object.keys(settingsFields).length > 0) {
            await this.settingsRepository.updateSettings(currentUser.id, settingsFields);
        }

        // An email change is held until the new address confirms it (#319):
        // the account keeps its address, and with it its verification, its
        // reset links and its sign-in, while a request waits for the link
        // mailed to the new one (`EmailService.confirmEmailChange` makes the
        // swap). A new request replaces the account's earlier one, so only
        // the latest link can confirm. The row goes in inactive and the
        // endpoint activates it once the confirmation mail is accepted.
        //
        // Without an email provider nothing can be confirmed, and no reset
        // link could ever reach either address, so the change applies at
        // once as it always has. Then a verification link attests to the
        // address it was sent to, and once the address changes none still
        // in flight may be used; password reset links and account-deletion
        // codes went to the old address too, which may be a mailbox the
        // owner is leaving because it is no longer theirs: they die with the
        // change, and so does any request an earlier, configured instance
        // left pending. A save that keeps the address (trimmed equal) leaves
        // them all alone.
        //
        // Tokens before the user row: the order verification and account
        // deletion take them in, so none of the three can wait on another
        // in a cycle.
        const holdEmailChange = emailChanging && options.HoldEmailChange;
        let pendingEmailChange: PendingEmailChange | undefined;
        if (emailChanging) {
            await this.userRepository.lockUserAuthTokens(currentUser.id);
            await this.emailChangeRequestRepository.deleteRequestsByUserId(currentUser.id);
            if (holdEmailChange) {
                pendingEmailChange = {
                    OldEmail: storedEmail,
                    NewEmail: email,
                    Token: crypto.randomUUID(),
                    CancelToken: crypto.randomUUID(),
                    ExpiresAt: Math.floor(Date.now() / 1000) + EMAIL_CHANGE_LIFETIME_SECONDS,
                };
                await this.emailChangeRequestRepository.createRequest({
                    user_id: currentUser.id,
                    old_email: pendingEmailChange.OldEmail,
                    new_email: pendingEmailChange.NewEmail,
                    token: pendingEmailChange.Token,
                    cancel_token: pendingEmailChange.CancelToken,
                    expires_at: pendingEmailChange.ExpiresAt,
                    active: false,
                });
            } else {
                await this.emailVerificationTokenRepository.deleteTokensByUserId(currentUser.id);
                await this.passwordResetTokenRepository.deleteTokensByUserId(currentUser.id);
                await this.accountDeletionTokenRepository.deleteTokensByUserId(currentUser.id);
            }
        }

        const locked = await this.userRepository.getUserByIdForUpdate(currentUser.id);
        if (
            locked == null
            || (email !== undefined && locked.email !== account.email)
            || (emailChanging && locked.password !== account.password)
        ) {
            throw new AccountChangedWhileSavingError();
        }

        // Only what this save changes. The address and its
        // verification are written only on a real change: writing back
        // the flag this save read could restore a verification an email
        // change away and back cleared meanwhile. A stored address that
        // differs only by surrounding spaces or letter case is saved
        // canonicalized when no other legacy row collides, its
        // verification untouched, so the session and the row agree.
        const fields: Partial<Pick<RepositoryUser, "username" | "email" | "email_verified">> = {};
        if (username !== undefined && username !== locked.username) fields.username = username;
        if (emailChanging && !holdEmailChange) {
            fields.email = email;
            fields.email_verified = false;
        } else if (canonicalizeLegacyEmail && email !== undefined && locked.email !== email) {
            fields.email = email;
        }

        if (Object.keys(fields).length > 0) {
            const written = await this.userRepository.updateUserProfile(currentUser.id, fields);
            if (written === "email_taken") throw new EmailTakenWhileSavingError();
        }
        const changedAt = changedTimezoneId !== undefined
            ? await this.recordTimezoneChange(currentUser.id, previousSettings.timezone_id, changedTimezoneId, currentUser.username)
            : undefined;
        if (fillChanged || calculationChanged) {
            await this.dayCacheService.invalidate(currentUser.id);
        } else if (changedAt !== undefined) {
            await this.dayCacheService.invalidate(currentUser.id, [{ start: changedAt, end: changedAt }]);
        }

        return {
            Success: true,
            Message: "Settings updated",
            MarkEmailVerified: emailChanging && !holdEmailChange ? false : locked.email_verified,
            Username: fields.username ?? locked.username,
            Email: fields.email ?? locked.email,
            EmailChanged: emailChanging && !holdEmailChange,
            ...(pendingEmailChange != null ? { PendingEmailChange: pendingEmailChange } : {}),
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
            if (credentials.VerifiedPasswordHash === account.password) return null;
            return credentials.PasswordProvided ? EMAIL_CHANGE_WRONG_PASSWORD : EMAIL_CHANGE_NEEDS_PASSWORD;
        }

        const signedInAt = credentials.BrowserSignedInAt;
        const elapsed = signedInAt == null ? null : Date.now() - signedInAt;
        const recent = elapsed != null && elapsed >= -SIGN_IN_CLOCK_SKEW_MS && elapsed <= RECENT_SIGN_IN_MS;
        return recent ? null : EMAIL_CHANGE_NEEDS_RECENT_SIGN_IN;
    }

    async isEmailChange(userId: number, email: unknown): Promise<boolean> {
        if (typeof email !== "string") return false;
        const account = await this.userRepository.getUserById(userId);
        return account != null && !sameEmail(account.email, email);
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
        const normalizedTimezoneName = parseBoundedString(timezoneName, {
            minLength: 1,
            maxLength: VARCHAR_MAX_LENGTH,
            trim: true,
        });
        if (normalizedTimezoneName == null) {
            return { Success: false, Message: "A valid timezone name is required" };
        }

        const timezone = await this.timezoneRepository.getTimezoneByName(normalizedTimezoneName);
        if (timezone == null) {
            return { Success: false, Message: `Unknown timezone: ${normalizedTimezoneName}` };
        }

        return await this.dayCacheService.read(userId, async () => {
            const previousSettings = await this.settingsRepository.getSettingsByUserIdForUpdate(userId);
            if (previousSettings?.timezone_id === timezone.id) return { Success: true, Message: "Timezone updated" };
            // A spelling change leaves the saved ID and reporting history intact.
            const previousZone = previousSettings && await this.settingsRepository.getUserTimezone(userId);
            if (previousZone?.timezoneName && sameTimezone(previousZone.timezoneName, timezone.name)) {
                return { Success: true, Message: "Timezone updated" };
            }

            if (previousSettings == null) {
                if (await this.userRepository.getUserById(userId) == null) {
                    return { Success: false, Message: "Account not found" };
                }
                const fallback = await this.timezoneRepository.getTimezoneByName(DEFAULT_TIMEZONE_NAME);
                if (fallback == null) return { Success: false, Message: "Default timezone is unavailable" };
                await this.settingsRepository.createSettings({ user_id: userId, timezone_id: timezone.id, entry_fill_type: "end_time" });
                await this.recordTimezoneChange(userId, fallback.id, timezone.id, username);
                await this.dayCacheService.invalidate(userId);
            } else {
                await this.settingsRepository.updateSettings(userId, { timezone_id: timezone.id });
                const changedAt = await this.recordTimezoneChange(userId, previousSettings.timezone_id, timezone.id, username);
                await this.dayCacheService.invalidate(userId, [{ start: changedAt, end: changedAt }]);
            }

            return { Success: true, Message: "Timezone updated" };
        });
    }

    private async recordTimezoneChange(userId: number, previousTimezoneId: number, timezoneId: number, username: string): Promise<number> {
        await this.ensureBaseline(userId, previousTimezoneId);
        const changedAt = Math.floor(Date.now() / 1000);
        await this.timezoneRepository.createTimezoneHistory({
            user_id: userId,
            timezone_id: timezoneId,
            changed_at: changedAt,
            changed_by: username,
        });
        return changedAt;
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
