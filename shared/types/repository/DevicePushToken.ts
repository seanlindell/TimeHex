export type PushPlatform = "ios" | "android";

/**
 * What a token is for. `live_activity_update` reaches the Live Activity a
 * device is showing, `live_activity_start` starts one where none shows.
 */
export type PushTokenKind = "live_activity_update" | "live_activity_start";

/** One push token of a signed-in device, as `device_push_tokens` stores it. */
export type DevicePushToken = {
    id: number;
    /** The API key the device signed in with; the token is deleted with it. */
    api_key_id: number;
    platform: PushPlatform;
    kind: PushTokenKind;
    token: string;
    /** Epoch milliseconds. */
    updated_at: number;
};
