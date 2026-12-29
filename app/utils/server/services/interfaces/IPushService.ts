import type { PushPlatform } from "~~/shared/types/repository/DevicePushToken";

/** Where a change to the timer came from. */
export type TimerChangeOrigin = {
  /** The API key that made it; null or omitted for a browser session. */
  apiKeyId?: number | null;
};

export type TimerChange = TimerChangeOrigin & {
  /** The change started a timer, rather than altering or stopping one. */
  started?: boolean;
};

/** A token as a client posts it, not yet checked. */
export type PushTokenInput = {
  platform: unknown;
  kind: unknown;
  token: unknown;
};

/**
 * Tells signed-in devices that the timer changed, on the platforms this server
 * is set up to push to. With none set up it does nothing and reads nothing, and
 * the apps go on finding changes by themselves.
 */
export interface IPushService {

  /** Whether this server can push to the platform's app. */
  isAvailable(platform: PushPlatform): boolean;

  /**
   * Save a push token for the device signed in with this API key, replacing
   * its earlier one of the same kind. False when it is not a valid token, the
   * server cannot push to that platform, or the key is gone.
   */
  registerToken(apiKeyId: number, input: PushTokenInput): Promise<boolean>;

  /** Forget a token of this API key's device. False when there was none. */
  deleteToken(apiKeyId: number, token: unknown): Promise<boolean>;

  /**
   * The account's timer changed. Call it after the change has committed:
   * devices are sent what is stored by then. Returns at once and never throws,
   * whatever becomes of the pushes. The device the change came from is left
   * out, because it shows its own changes itself, and a push would race it.
   */
  timerChanged(userId: number, change?: TimerChange): void;

  /** The bucket was renamed or recolored: devices showing it are told. */
  bucketChanged(userId: number, bucketId: number): void;

  /** Resolves when nothing is being sent. */
  whenIdle(): Promise<void>;
}
