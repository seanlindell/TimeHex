import type { DevicePushToken, PushPlatform, PushTokenKind } from "~~/shared/types/repository/DevicePushToken";

/** The running timer, as a device draws it. */
export type PushedTimer = {
    bucketName: string;
    bucketColor: string | null;
    description: string | null;
    /** Epoch seconds. */
    startTime: number;
};

/** What a device has to be told. */
export type TimerPush = {
    /** The timer as it is now; null when none is running. */
    timer: PushedTimer | null;
    /**
     * A timer was started, so a device showing nothing should begin to show
     * it. False for a change to a timer that was already running, which must
     * not bring back what someone has dismissed.
     */
    started: boolean;
    /** Epoch seconds just before `timer` was read. Later pushes carry later ones. */
    timestamp: number;
};

/**
 * One platform's way of delivering a push. `PushService` decides who hears of a
 * change and keeps the tokens; a channel knows what its platform wants to be
 * sent. Adding a platform is a channel, registered in `PushService`, and its
 * token kinds in the schema.
 */
export interface IPushChannel {

    readonly platform: PushPlatform;

    /** Whether this server has the credentials the platform asks for. */
    isConfigured(): boolean;

    /** Whether the platform could have issued this as a token of this kind. */
    acceptsToken(kind: PushTokenKind, token: string): boolean;

    /**
     * Tell one device, given every token it registered. Returns the tokens
     * that have no further use: refused by the platform, or spent. Rejects only
     * on a bug; a delivery that fails is logged and given up on.
     */
    deliver(tokens: DevicePushToken[], push: TimerPush): Promise<string[]>;
}
