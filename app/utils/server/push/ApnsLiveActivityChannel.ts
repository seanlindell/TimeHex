import { importPKCS8, SignJWT } from "jose";
import { logServerError } from "~~/shared/server/errorLog";
import type { DevicePushToken, PushTokenKind } from "~~/shared/types/repository/DevicePushToken";
import type { ApnsResponse, IApnsTransport } from "./ApnsTransport";
import type { ApnsConfig } from "./apnsConfig";
import { apnsConfigFromEnv } from "./apnsConfig";
import type { IPushChannel, PushedTimer, TimerPush } from "./IPushChannel";

// Apple refuses a provider token over an hour old, and one renewed more than
// once in 20 minutes.
const PROVIDER_TOKEN_LIFETIME_SECONDS = 50 * 60;
const PROVIDER_TOKEN_MINIMUM_SECONDS = 20 * 60;

/** ActivityKit reads a `Date` as seconds since 2001-01-01, not since 1970. */
const REFERENCE_DATE_EPOCH = 978_307_200;

/**
 * When the card starts to say it may be out of date. An updated card belongs
 * to an app that will hear of the next change, so it matches the app's own
 * `FlowActivityController.pushedStaleTolerance`. A started one cannot be
 * updated until the app has woken and registered it, so it is trusted for less.
 */
const UPDATED_STALE_SECONDS = 4 * 60 * 60;
const STARTED_STALE_SECONDS = 60 * 60;

// How long Apple keeps a push for a phone that is offline. A started card is
// worthless once stale; an end matters for as long as an activity can live.
const UPDATE_EXPIRATION_SECONDS = 8 * 60 * 60;
const START_EXPIRATION_SECONDS = STARTED_STALE_SECONDS;

// Apple's limit is 4 KB for the whole payload. The card shows one line of each.
const MAX_NAME_LENGTH = 100;
const MAX_DESCRIPTION_LENGTH = 200;
const MAX_TOKEN_LENGTH = 1_024;

/** Apple's answers that mean the token will never work here again. */
const DEAD_TOKEN_REASONS = new Set(["BadDeviceToken", "DeviceTokenNotForTopic", "ExpiredToken", "Unregistered"]);

type Outcome = "delivered" | "deadToken" | "failed";

interface ApnsLiveActivityChannelDependencies {
  apnsTransport: IApnsTransport;
}

/**
 * Shows the running timer on an iPhone's Lock Screen and Dynamic Island, by
 * starting, updating and ending the app's Live Activity through APNs.
 *
 * The payload is ActivityKit's, not this API's: `content-state` and
 * `attributes` are decoded into the app's `FlowActivityAttributes`
 * (`ios/TimeHexShared/LiveActivity`) with Swift's default strategies, and one
 * that does not match is dropped by the phone without a word. Change the two
 * together; `ios/TimeHexTests/FlowPushPayloadTests.swift` decodes the same
 * payloads the tests here expect.
 */
export class ApnsLiveActivityChannel implements IPushChannel {

    readonly platform = "ios";

    private apnsTransport: IApnsTransport;
    private providerToken: { value: string; issuedAt: number; keyId: string; teamId: string } | null = null;

    constructor({ apnsTransport }: ApnsLiveActivityChannelDependencies) {
        this.apnsTransport = apnsTransport;
    }

    isConfigured(): boolean {
        return apnsConfigFromEnv() !== null;
    }

    acceptsToken(_kind: PushTokenKind, token: string): boolean {
        // Hexadecimal bytes. Apple says not to assume a length, and the token
        // becomes part of a path, so nothing else is let through.
        return token.length <= MAX_TOKEN_LENGTH && /^(?:[0-9a-f]{2})+$/i.test(token);
    }

    async deliver(tokens: DevicePushToken[], push: TimerPush): Promise<string[]> {
        const config = apnsConfigFromEnv();
        if (config === null) return [];

        const update = tokens.find((token) => token.kind === "live_activity_update");
        const start = tokens.find((token) => token.kind === "live_activity_start");
        const spent: string[] = [];

        if (update !== undefined) {
            const outcome = push.timer === null
                ? await this.send(config, update.token, endPayload(push.timestamp), push.timestamp + UPDATE_EXPIRATION_SECONDS)
                : await this.send(config, update.token, updatePayload(push.timer, push.timestamp), push.timestamp + UPDATE_EXPIRATION_SECONDS);

            // An ended activity never takes another update, so its token goes
            // too, and the next timer to start is started anew.
            if (outcome === "deadToken" || (outcome === "delivered" && push.timer === null)) spent.push(update.token);
            // The card is there, or it may be: a second one would be worse.
            if (outcome !== "deadToken") return spent;
        }

        if (start !== undefined && push.timer !== null && push.started) {
            const outcome = await this.send(config, start.token, startPayload(push.timer, push.timestamp), push.timestamp + START_EXPIRATION_SECONDS);
            if (outcome === "deadToken") spent.push(start.token);
        }
        return spent;
    }

    private async send(config: ApnsConfig, deviceToken: string, aps: Record<string, unknown>, expiration: number): Promise<Outcome> {
        let response: ApnsResponse;
        try {
            response = await this.apnsTransport.send({
                origin: config.origin,
                deviceToken,
                headers: {
                    "authorization": `bearer ${await this.getProviderToken(config)}`,
                    "apns-topic": `${config.topic}.push-type.liveactivity`,
                    "apns-push-type": "liveactivity",
                    // Delivered at once. Every push here is a change someone
                    // just made, never a tick of the clock.
                    "apns-priority": "10",
                    "apns-expiration": String(expiration),
                },
                body: JSON.stringify({ aps }),
            });
        } catch (error) {
            logServerError("ApnsLiveActivityChannel: a push could not be sent", error);
            return "failed";
        }

        if (response.status === 200) return "delivered";
        if (response.status === 410 || (response.reason !== null && DEAD_TOKEN_REASONS.has(response.reason))) {
            // An ended activity answers this way, so it is no fault. The other
            // reasons are: a server set up for the wrong app or environment
            // refuses every token.
            if (response.status !== 410) {
                console.warn(`ApnsLiveActivityChannel: APNs refused a token (${response.reason}). If this repeats, check APNS_TOPIC and APNS_ENVIRONMENT.`);
            }
            return "deadToken";
        }

        if (response.status === 403) this.discardProviderToken();
        console.warn(`ApnsLiveActivityChannel: APNs refused a push: ${response.status} ${response.reason ?? "(no reason)"}`);
        return "failed";
    }

    private async getProviderToken({ keyId, teamId, privateKey }: ApnsConfig): Promise<string> {
        const now = Math.floor(Date.now() / 1000);
        const cached = this.providerToken;
        if (cached !== null && cached.keyId === keyId && cached.teamId === teamId && now - cached.issuedAt < PROVIDER_TOKEN_LIFETIME_SECONDS) {
            return cached.value;
        }

        const value = await new SignJWT({ iss: teamId })
            .setProtectedHeader({ alg: "ES256", kid: keyId })
            .setIssuedAt(now)
            .sign(await importPKCS8(privateKey, "ES256"));
        this.providerToken = { value, issuedAt: now, keyId, teamId };
        return value;
    }

    /** Sign a new one for the next push, unless Apple would refuse that as too soon. */
    private discardProviderToken(): void {
        const issuedAt = this.providerToken?.issuedAt ?? 0;
        if (Date.now() / 1000 - issuedAt >= PROVIDER_TOKEN_MINIMUM_SECONDS) this.providerToken = null;
    }
}

/** `FlowActivityAttributes.ContentState`. */
function contentState(timer: PushedTimer): Record<string, unknown> {
    return {
        bucketName: truncate(timer.bucketName, MAX_NAME_LENGTH),
        bucketColorHex: timer.bucketColor,
        flowDescription: timer.description === null ? null : truncate(timer.description, MAX_DESCRIPTION_LENGTH),
        startedAt: timer.startTime - REFERENCE_DATE_EPOCH,
    };
}

function updatePayload(timer: PushedTimer, timestamp: number): Record<string, unknown> {
    return {
        "timestamp": timestamp,
        "event": "update",
        "content-state": contentState(timer),
        "stale-date": timestamp + UPDATED_STALE_SECONDS,
    };
}

function startPayload(timer: PushedTimer, timestamp: number): Record<string, unknown> {
    return {
        "timestamp": timestamp,
        "event": "start",
        "content-state": contentState(timer),
        "stale-date": timestamp + STARTED_STALE_SECONDS,
        "attributes-type": "FlowActivityAttributes",
        // The app replaces an activity by its age, which it reads from here.
        "attributes": { requestedAt: timestamp - REFERENCE_DATE_EPOCH },
        // iOS 18 and later issue a token for the new activity when asked;
        // earlier versions always do, and ignore this.
        "input-push-token": 1,
        // Apple requires one for a start. Without `sound` it is silent.
        "alert": {
            title: "Timer started",
            body: truncate(timer.bucketName, MAX_NAME_LENGTH),
        },
    };
}

function endPayload(timestamp: number): Record<string, unknown> {
    return {
        "timestamp": timestamp,
        "event": "end",
        // Taken off the Lock Screen at once, as the app does itself: a date in
        // the past. The state is never read, but has to decode.
        "dismissal-date": timestamp - 60,
        "content-state": contentState({ bucketName: "Stopped", bucketColor: null, description: null, startTime: timestamp }),
    };
}

/** By code point, so an emoji is never cut in half. */
function truncate(text: string, length: number): string {
    const characters = Array.from(text);
    return characters.length <= length ? text : `${characters.slice(0, length - 1).join("")}…`;
}
