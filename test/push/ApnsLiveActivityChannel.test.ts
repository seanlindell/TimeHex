import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { exportPKCS8, generateKeyPair, jwtVerify } from "jose";
import { ApnsLiveActivityChannel } from "~~/app/utils/server/push/ApnsLiveActivityChannel";
import type { ApnsRequest, ApnsResponse } from "~~/app/utils/server/push/ApnsTransport";
import { apnsConfigProblems } from "~~/app/utils/server/push/apnsConfig";
import type { TimerPush } from "~~/app/utils/server/push/IPushChannel";
import type { DevicePushToken, PushTokenKind } from "~~/shared/types/repository/DevicePushToken";

const NOW_S = 1_782_000_000;
const UPDATE = "aa11";
const START = "bb22";

const keys = await generateKeyPair("ES256", { extractable: true });
const privateKey = await exportPKCS8(keys.privateKey);

const push: TimerPush = {
	timer: { bucketName: "Deep Work", bucketColor: "#22c55e", description: "Draft", startTime: NOW_S - 600 },
	started: true,
	timestamp: NOW_S,
};

let requests: ApnsRequest[];
let answers: Record<string, ApnsResponse | Error>;
let channel: ApnsLiveActivityChannel;

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(NOW_S * 1000);
	vi.stubEnv("APNS_TEAM_ID", "TEAM123456");
	vi.stubEnv("APNS_KEY_ID", "KEY1234567");
	// As a single line, the way an .env file holds it.
	vi.stubEnv("APNS_PRIVATE_KEY", privateKey.replace(/\n/g, "\\n"));
	vi.stubEnv("APNS_TOPIC", "");
	vi.stubEnv("APNS_ENVIRONMENT", "");
	vi.spyOn(console, "warn").mockImplementation(() => {});
	vi.spyOn(console, "error").mockImplementation(() => {});
	requests = [];
	answers = {};
	channel = new ApnsLiveActivityChannel({
		apnsTransport: {
			send: async (request) => {
				requests.push(request);
				const answer = answers[request.deviceToken] ?? { status: 200, reason: null };
				if (answer instanceof Error) throw answer;
				return answer;
			},
		},
	});
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
});

function token(kind: PushTokenKind, value: string): DevicePushToken {
	return { id: 1, api_key_id: 1, platform: "ios", kind, token: value, updated_at: 0 };
}

const showing = [token("live_activity_update", UPDATE), token("live_activity_start", START)];
const notShowing = [token("live_activity_start", START)];

function payload(request: ApnsRequest | undefined): Record<string, unknown> {
	return (JSON.parse(request!.body) as { aps: Record<string, unknown> }).aps;
}

/** What was sent, as [token, event]. */
function sent(): [string, unknown][] {
	return requests.map((request) => [request.deviceToken, payload(request).event]);
}

describe("what a phone is sent", () => {
	// `ios/TimeHexTests/FlowPushPayloadTests.swift` decodes these same payloads
	// into the app's types. Change them there too.
	it("updates the card that is showing", async () => {
		expect(await channel.deliver(showing, push)).toEqual([]);

		expect(requests).toHaveLength(1);
		expect(requests[0]!.deviceToken).toBe(UPDATE);
		expect(payload(requests[0])).toEqual({
			"timestamp": NOW_S,
			"event": "update",
			"content-state": {
				bucketName: "Deep Work",
				bucketColorHex: "#22c55e",
				flowDescription: "Draft",
				// Seconds since 2001, how Swift decodes a Date by default.
				startedAt: 803_692_200,
			},
			"stale-date": NOW_S + 4 * 3600,
		});
	});

	it("starts a card where none is showing, with the alert Apple requires", async () => {
		expect(await channel.deliver(notShowing, push)).toEqual([]);

		expect(requests).toHaveLength(1);
		expect(payload(requests[0])).toEqual({
			"timestamp": NOW_S,
			"event": "start",
			"content-state": {
				bucketName: "Deep Work",
				bucketColorHex: "#22c55e",
				flowDescription: "Draft",
				startedAt: 803_692_200,
			},
			"stale-date": NOW_S + 3600,
			"attributes-type": "FlowActivityAttributes",
			"attributes": { requestedAt: 803_692_800 },
			"input-push-token": 1,
			"alert": { title: "Timer started", body: "Deep Work" },
		});
	});

	it("ends the card at once when the timer stops, and is then done with its token", async () => {
		expect(await channel.deliver(showing, { ...push, timer: null, started: false })).toEqual([UPDATE]);

		expect(requests).toHaveLength(1);
		expect(payload(requests[0])).toEqual({
			"timestamp": NOW_S,
			"event": "end",
			"dismissal-date": NOW_S - 60,
			"content-state": { bucketName: "Stopped", bucketColorHex: null, flowDescription: null, startedAt: 803_692_800 },
		});
	});

	it("is addressed to the app's Live Activities, at high priority", async () => {
		await channel.deliver(showing, push);

		expect(requests[0]!.origin).toBe("https://api.push.apple.com");
		expect(requests[0]!.headers).toEqual({
			"authorization": expect.stringMatching(/^bearer /),
			"apns-topic": "net.timehex.app.push-type.liveactivity",
			"apns-push-type": "liveactivity",
			"apns-priority": "10",
			"apns-expiration": String(NOW_S + 8 * 3600),
		});
	});

	it("follows the configured app and environment", async () => {
		vi.stubEnv("APNS_TOPIC", "com.example.timehex.app");
		vi.stubEnv("APNS_ENVIRONMENT", "sandbox");
		await channel.deliver(showing, push);

		expect(requests[0]!.origin).toBe("https://api.sandbox.push.apple.com");
		expect(requests[0]!.headers["apns-topic"]).toBe("com.example.timehex.app.push-type.liveactivity");
	});

	it("fits Apple's 4 KB whatever the names hold", async () => {
		for (const text of ["😀", "\u0001", "é"]) {
			await channel.deliver(notShowing, {
				...push,
				timer: { ...push.timer!, bucketName: text.repeat(255), description: text.repeat(255) },
			});
		}

		for (const request of requests) expect(Buffer.byteLength(request.body)).toBeLessThanOrEqual(4096);
		expect((payload(requests[0])["content-state"] as { bucketName: string }).bucketName).toBe(`${"😀".repeat(99)}…`);
	});
});

describe("who is sent what", () => {
	it("starts no card for a change to a timer that was already running, or for a stop", async () => {
		await channel.deliver(notShowing, { ...push, started: false });
		await channel.deliver(notShowing, { ...push, timer: null });
		expect(requests).toEqual([]);
	});

	it("starts a new card when the old one turns out to be gone", async () => {
		answers[UPDATE] = { status: 410, reason: "Unregistered" };
		expect(await channel.deliver(showing, push)).toEqual([UPDATE]);
		expect(sent()).toEqual([[UPDATE, "update"], [START, "start"]]);
	});

	it("leaves a dismissed card dismissed until the next timer starts", async () => {
		answers[UPDATE] = { status: 410, reason: "Unregistered" };
		expect(await channel.deliver(showing, { ...push, started: false })).toEqual([UPDATE]);
		expect(sent()).toEqual([[UPDATE, "update"]]);
	});

	it.each([
		["a refusal", { status: 429, reason: "TooManyRequests" }],
		["a server error", { status: 503, reason: "ServiceUnavailable" }],
		["no connection", new Error("ECONNRESET")],
	])("keeps the token after %s, and does not risk a second card", async (_name, answer) => {
		answers[UPDATE] = answer;
		expect(await channel.deliver(showing, push)).toEqual([]);
		expect(await channel.deliver(showing, { ...push, timer: null })).toEqual([]);
		expect(requests.every((request) => request.deviceToken === UPDATE)).toBe(true);
	});

	it.each(["BadDeviceToken", "DeviceTokenNotForTopic"])("gives back a token refused as %s", async (reason) => {
		answers[START] = { status: 400, reason };
		expect(await channel.deliver(notShowing, push)).toEqual([START]);
	});

	it("logs no token and no key", async () => {
		answers[UPDATE] = { status: 400, reason: "BadDeviceToken" };
		answers[START] = new Error(`could not reach /3/device/${START}`);
		await channel.deliver(showing, push);

		const log = JSON.stringify([vi.mocked(console.warn).mock.calls, vi.mocked(console.error).mock.calls]);
		expect(log).toContain("BadDeviceToken");
		expect(log).not.toContain(UPDATE);
		expect(log).not.toContain(START);
	});
});

describe("the provider token", () => {
	const bearer = (index: number) => requests[index]!.headers.authorization!.replace("bearer ", "");

	it("is signed the way Apple asks", async () => {
		await channel.deliver(showing, push);

		const { payload: claims, protectedHeader } = await jwtVerify(bearer(0), keys.publicKey);
		expect(protectedHeader).toEqual({ alg: "ES256", kid: "KEY1234567" });
		expect(claims).toEqual({ iss: "TEAM123456", iat: NOW_S });
	});

	it("is reused for 50 minutes and then renewed", async () => {
		await channel.deliver(showing, push);
		vi.setSystemTime((NOW_S + 49 * 60) * 1000);
		await channel.deliver(showing, push);
		vi.setSystemTime((NOW_S + 50 * 60) * 1000);
		await channel.deliver(showing, push);

		expect(bearer(1)).toBe(bearer(0));
		expect(bearer(2)).not.toBe(bearer(0));
	});

	it("is replaced after Apple refuses it, but not within 20 minutes", async () => {
		answers[UPDATE] = { status: 403, reason: "ExpiredProviderToken" };
		await channel.deliver(showing, push);
		await channel.deliver(showing, push);
		expect(bearer(1)).toBe(bearer(0));

		vi.setSystemTime((NOW_S + 21 * 60) * 1000);
		await channel.deliver(showing, push);
		await channel.deliver(showing, push);
		expect(bearer(3)).not.toBe(bearer(0));
	});

	it("that cannot be signed fails the push and nothing else", async () => {
		vi.stubEnv("APNS_PRIVATE_KEY", "not a key");
		expect(await channel.deliver(showing, push)).toEqual([]);
		expect(requests).toEqual([]);
	});
});

describe("tokens it accepts", () => {
	it.each([
		["ab12", true],
		["AB12".repeat(64), true],
		["", false],
		["abc", false],
		["ab/../cd", false],
		["ab12\n", false],
		["ab".repeat(513), false],
	])("%j: %s", (value, accepted) => {
		expect(channel.acceptsToken("live_activity_update", value)).toBe(accepted);
	});
});

describe("the settings", () => {
	it("are off until the key is all there", () => {
		expect(channel.isConfigured()).toBe(true);
		expect(apnsConfigProblems()).toEqual([]);

		vi.stubEnv("APNS_KEY_ID", " ");
		expect(channel.isConfigured()).toBe(false);
		expect(apnsConfigProblems()).toEqual([expect.stringContaining("APNS_KEY_ID is not set")]);

		vi.stubEnv("APNS_TEAM_ID", "");
		vi.stubEnv("APNS_PRIVATE_KEY", "");
		expect(apnsConfigProblems()).toEqual([]);
	});

	it("are off for an environment nobody knows", () => {
		vi.stubEnv("APNS_ENVIRONMENT", "staging");
		expect(channel.isConfigured()).toBe(false);
		expect(apnsConfigProblems()).toEqual([expect.stringContaining("APNS_ENVIRONMENT")]);
	});

	it("name a key that is not one, without quoting it", () => {
		vi.stubEnv("APNS_PRIVATE_KEY", "secret nonsense");
		expect(apnsConfigProblems()).toEqual([expect.stringContaining("APNS_PRIVATE_KEY")]);
		expect(apnsConfigProblems()[0]).not.toContain("nonsense");
	});
});
