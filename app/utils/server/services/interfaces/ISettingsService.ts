import type { Settings } from "~~/shared/types/service/Settings";
import type { SettingsView } from "~~/shared/types/view/SettingsView";

/** The values a user can change on the settings page. */
export type UpdateSettingsInput = {
  username: string;
  email: string;
  timeZoneId: number;
  entryFillType: Settings["EntryFillType"];
  percentageCalculationType?: Settings["GoalPercentageCalculationType"];
};

/** The identity of the user whose settings are being updated. */
export type SettingsUser = {
  id: number;
  username: string;
  email: string;
  emailVerified: boolean;
};

/** Result of a settings update, including the value the endpoint needs to refresh the session. */
export type SettingsUpdateResult = {
  Success: boolean;
  Message: string;
  MarkEmailVerified: boolean;
};

export interface ISettingsService {
  getUserSettings(userId: number): Promise<SettingsView | null>;

  updateUserSettings(currentUser: SettingsUser, input: UpdateSettingsInput): Promise<SettingsUpdateResult>;
}
