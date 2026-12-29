import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { exportPKCS8, generateKeyPair } from "jose";
import type { ApnsRequest, ApnsResponse } from "~~/app/utils/server/push/ApnsTransport";
import { hashOneTimeToken } from "~~/app/utils/server/repositories/oneTimeToken";
import { resolve } from "../helpers/container";
import { query, waitForBlockedStatement } from "../helpers/database";
import { createBucket, createUser } from "../helpers/factories";

/**
 * The push tokens of signed-in devices, and what becomes of them: one of each
 * kind per API key, one key per token, gone with the key however it goes. Then
 * a timer change all the way from the service that makes it to what is handed
 * to APNs, which is a stub here (`test/push/ApnsTransport.test.ts` has the
 * connection itself).
 */

let sent: { token: string; aps: Record<string, unknown> }[];
let answers: Map<string, ApnsResponse>;

const pushService = resolve("pushService");
const flowService = resolve("flowService");

beforeEach(async () => {
	const { privateKey } = await generateKeyPair("ES256", { extractable: true });
	vi.stubEnv("APNS_TEAM_ID", "TEAM123456");
	vi.stubEnv("APNS_KEY_ID", "KEY1234567");
	vi.stubEnv("APNS_PRIVATE_KEY", await exportPKCS8(privateKey));
	vi.stubEnv("APNS_TOPIC", "");
	vi.stubEnv("APNS_ENVIRONMENT", "");
	sent = [];
	answers = new Map();
	vi.spyOn(resolve("apnsTransport"), "send").mockImplementation(async (request: ApnsRequest) => {
		sent.push({ token: request.deviceToken, aps: (JSON.parse(request.body) as { aps: Record<string, unknown> }).aps });
		return answers.get(request.deviceToken) ?? { status: 200, reason: null };
	});
});

afterEach(async () => {
	await pushService.whenIdle();
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
});

let serial = 0;
function newToken(): string {
	return `${Date.now().toString(16).padStart(12, "0")}${(serial++).toString(16).padStart(8, "0")}`;
}

async function signIn(userId: number): Promise<number> {
	return (await resolve("apiKeyService").createApiKey(userId, "iPhone", "edit", 0))!.Id;
}

async function register(apiKeyId: number, kind: "live_activity_update" | "live_activity_start", token = newToken()): Promise<string> {
	expect(await pushService.registerToken(apiKeyId, { platform: "ios", kind, token })).toBe(true);
	return token;
}

async function stored(apiKeyId: number): Promise<string[]> {
	const rows = await query<{ token: string }>(sql`
		SELECT token FROM device_push_tokens WHERE api_key_id = ${apiKeyId} ORDER BY kind`);
	return rows.map((row) => row.token);
}

describe("registering a token", () => {
	it("keeps the latest of each kind", async () => {
		const key = await signIn((await createUser()).id);
		await register(key, "live_activity_update");
		const update = await register(key, "live_activity_update");
		const start = await register(key, "live_activity_start");
		await register(key, "live_activity_start", start);

		expect(await stored(key)).toEqual([update, start]);
	});

	it("moves a device's token to whoever signed in on it last", async () => {
		const before = await signIn((await createUser()).id);
		const after = await signIn((await createUser()).id);
		const token = await register(before, "live_activity_start");
		await register(after, "live_activity_start", token);

		expect(await stored(before)).toEqual([]);
		expect(await stored(after)).toEqual([token]);
	});

	it("takes registrations of one key arriving together", async () => {
		const key = await signIn((await createUser()).id);
		const token = newToken();
		await Promise.all(Array.from({ length: 5 }, () => register(key, "live_activity_update", token)));

		expect(await stored(key)).toEqual([token]);
	});

	it("saves nothing for a key that is being deleted", async () => {
		const user = await createUser();
		const key = await signIn(user.id);
		let locked!: () => void;
		const deleted = new Promise<void>((done) => { locked = done; });
		let release!: () => void;
		const proceed = new Promise<void>((done) => { release = done; });

		const deleting = resolve("transactionManager").run(async () => {
			await resolve("apiKeyService").deleteApiKey(user.id, key);
			locked();
			await proceed;
		});
		await deleted;
		const registering = pushService.registerToken(key, { platform: "ios", kind: "live_activity_start", token: newToken() });
		await waitForBlockedStatement("api_keys");
		release();
		await deleting;

		expect(await registering).toBe(false);
		expect(await stored(key)).toEqual([]);
	});

	it("lets a key delete its own token only", async () => {
		const user = await createUser();
		const [phone, tablet] = [await signIn(user.id), await signIn(user.id)];
		const token = await register(phone, "live_activity_update");

		expect(await pushService.deleteToken(tablet, token)).toBe(false);
		expect(await pushService.deleteToken(phone, token)).toBe(true);
		expect(await stored(phone)).toEqual([]);
	});
});

describe("the end of a sign-in", () => {
	it("takes the tokens of the key that signed out, and no other", async () => {
		const user = await createUser();
		const [phone, tablet] = [await signIn(user.id), await signIn(user.id)];
		await register(phone, "live_activity_start");
		const kept = await register(tablet, "live_activity_start");

		expect(await resolve("apiKeyService").deleteApiKey(user.id, phone)).toBe(true);

		expect(await stored(phone)).toEqual([]);
		expect(await stored(tablet)).toEqual([kept]);
	});

	it("takes every token when the password is reset, which ends every key", async () => {
		const user = await createUser();
		const key = await signIn(user.id);
		await register(key, "live_activity_start");
		const token = `reset-${newToken()}`;
		await query(sql`
			INSERT INTO password_reset_tokens (user_id, token, expires_at)
			VALUES (${user.id}, ${hashOneTimeToken(token)}, ${Math.floor(Date.now() / 1000) + 600})`);

		await resolve("passwordResetService").completePasswordReset(token, "hashed");

		expect(await stored(key)).toEqual([]);
	});

	it("takes them with the account", async () => {
		const user = await createUser();
		const key = await signIn(user.id);
		await register(key, "live_activity_update");

		await resolve("userService").deleteAccount(user.id);

		expect(await stored(key)).toEqual([]);
		expect(await query(sql`SELECT id FROM users WHERE id = ${user.id}`)).toHaveLength(0);
	});
});

describe("a timer change", () => {
	async function setUp() {
		const user = await createUser();
		const bucket = { id: await createBucket(user.id, { name: "Deep Work", code: "DW" }) };
		const [phone, tablet] = [await signIn(user.id), await signIn(user.id)];
		return { user, bucket, phone, tablet };
	}

	it("starts, updates and ends the card on the account's other devices", async () => {
		const { user, bucket, phone, tablet } = await setUp();
		const start = await register(phone, "live_activity_start");
		await register(tablet, "live_activity_start");
		const other = await setUp();
		await register(other.phone, "live_activity_start");

		// Started on the tablet: the phone hears of it, and nobody else.
		expect(await flowService.newFlow(user.id, { timeBucketId: bucket.id }, { apiKeyId: tablet })).toBe(true);
		await pushService.whenIdle();
		expect(sent.map(({ token, aps }) => [token, aps.event])).toEqual([[start, "start"]]);

		// The phone woke up and registered the card it now shows.
		const update = await register(phone, "live_activity_update");
		sent = [];
		expect(await flowService.replaceFlow(user.id, { timeBucketId: bucket.id, description: "Draft" }, { apiKeyId: null })).toBe(true);
		await pushService.whenIdle();
		expect(sent.map(({ token, aps }) => [token, aps.event])).toEqual([[update, "update"]]);
		expect(sent[0]!.aps["content-state"]).toMatchObject({ bucketName: "Deep Work", flowDescription: "Draft" });

		// The card is gone after a stop, so only the start token is left.
		sent = [];
		expect(await flowService.stopFlow(user.id, {}, { apiKeyId: null })).toBe(true);
		await pushService.whenIdle();
		expect(sent.map(({ token, aps }) => [token, aps.event])).toEqual([[update, "end"]]);
		expect(await stored(phone)).toEqual([start]);
	});

	it("shows a renamed bucket, and ends with a deleted one", async () => {
		const { user, bucket, phone } = await setUp();
		await flowService.newFlow(user.id, { timeBucketId: bucket.id });
		await pushService.whenIdle();
		await register(phone, "live_activity_update");
		sent = [];

		const buckets = resolve("bucketService");
		expect(await buckets.updateBucket(bucket.id, user.id, "Focus", "DW", "#111111")).toMatchObject({ success: true });
		await pushService.whenIdle();
		expect(sent.map(({ aps }) => aps["content-state"])).toEqual([expect.objectContaining({ bucketName: "Focus", bucketColorHex: "#111111" })]);

		expect(await buckets.deleteBucket(bucket.id, user.id)).toBe(true);
		expect(await buckets.permanentlyDeleteBucket(bucket.id, user.id)).toBe(true);
		await pushService.whenIdle();
		expect(sent.map(({ aps }) => aps.event)).toEqual(["update", "end"]);
	});

	it("goes through, at once, while APNs hangs and then fails", async () => {
		const { user, bucket, phone } = await setUp();
		await register(phone, "live_activity_start");
		vi.spyOn(console, "error").mockImplementation(() => {});
		let fail!: (error: Error) => void;
		vi.mocked(resolve("apnsTransport").send).mockImplementation(async () => await new Promise((_done, reject) => { fail = reject; }));

		expect(await flowService.newFlow(user.id, { timeBucketId: bucket.id })).toBe(true);
		await vi.waitFor(() => { expect(fail).toBeDefined(); });
		expect(await flowService.stopFlow(user.id)).toBe(true);
		expect((await flowService.getCurrentFlow(user.id)).IsRunning).toBe(false);

		fail(new Error("no route to host"));
		await pushService.whenIdle();
		expect(await stored(phone)).toHaveLength(1);
	});

	it("forgets a token Apple no longer knows", async () => {
		const { user, bucket, phone } = await setUp();
		const start = await register(phone, "live_activity_start");
		answers.set(start, { status: 410, reason: "Unregistered" });

		await flowService.newFlow(user.id, { timeBucketId: bucket.id });
		await pushService.whenIdle();

		expect(await stored(phone)).toEqual([]);
	});

	it("reaches nobody on a server without push", async () => {
		const { user, bucket, phone } = await setUp();
		await register(phone, "live_activity_start");
		vi.stubEnv("APNS_KEY_ID", "");

		expect(await flowService.newFlow(user.id, { timeBucketId: bucket.id })).toBe(true);
		await pushService.whenIdle();
		expect(sent).toEqual([]);
		expect(await pushService.registerToken(phone, { platform: "ios", kind: "live_activity_start", token: newToken() })).toBe(false);
	});
});
