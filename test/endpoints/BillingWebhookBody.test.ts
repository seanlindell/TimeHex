import { createHmac } from "node:crypto";
import { PassThrough } from "node:stream";
import { getHeader, readRawBody } from "h3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PaddleBillingService } from "~~/app/utils/server/services/PaddleBillingService";
import { mockPaddleApiService, mockUserRepository } from "../helpers/mocks";

// The billing webhook verifies Paddle's signature over the exact bytes it was
// sent. Since the body limit (hackathon security review S3), those bytes reach
// `readRawBody` through the capped reader `00.bodyLimit` installs, so a signed
// delivery must still read back byte for byte, a character split across
// chunks included. The real middleware, h3 reader, webhook route and
// signature check run here; only the user repository is mocked.

const SECRET = "pdl_ntfset_test_secret";

vi.stubGlobal("defineEventHandler", (handler: unknown) => handler);
vi.stubGlobal("defineRouteMeta", () => undefined);
vi.stubGlobal("setResponseHeader", vi.fn());
vi.stubGlobal("readRawBody", readRawBody);
vi.stubGlobal("getHeader", getHeader);
vi.stubGlobal("isBillingConfigured", () => true);
vi.stubGlobal("createError", (input: { statusCode: number; statusMessage: string }) =>
	Object.assign(new Error(input.statusMessage), { statusCode: input.statusCode }));

const bodyLimit = (await import("~~/server/middleware/00.bodyLimit")).default as unknown as (event: unknown) => Promise<void>;
const webhook = (await import("~~/server/api/billing/webhook.post")).default as unknown as (
	event: unknown,
) => Promise<{ Success: boolean; Message: string }>;

function signedDelivery() {
	const body = JSON.stringify({
		event_id: "evt_01",
		event_type: "subscription.activated",
		occurred_at: new Date().toISOString(),
		notification_id: "ntf_01",
		data: {
			id: "sub_01",
			status: "active",
			customer_id: "ctm_01",
			created_at: new Date(Date.now() - 60_000).toISOString(),
			// Multi-byte characters, split across chunks below.
			custom_data: { user_id: 7, note: "Café – 東京 ✓" },
			current_billing_period: { starts_at: new Date().toISOString(), ends_at: new Date(Date.now() + 30 * 86_400_000).toISOString() },
			scheduled_change: null,
			next_billed_at: null,
			items: [],
		},
	});
	const ts = Math.floor(Date.now() / 1000);
	const h1 = createHmac("sha256", SECRET).update(`${ts}:${body}`).digest("hex");
	return { bytes: Buffer.from(body, "utf8"), signature: `ts=${ts};h1=${h1}` };
}

describe("billing webhook behind the body limit", () => {
	let applySubscriptionEvent: ReturnType<typeof vi.fn>;
	let service: PaddleBillingService;

	beforeEach(() => {
		vi.stubEnv("PADDLE_WEBHOOK_SECRET", SECRET);
		const userRepository = mockUserRepository();
		vi.mocked(userRepository.getUserById).mockResolvedValue({ id: 7, subscription_updated_at: null } as never);
		vi.mocked(userRepository.getUserByBillingSubscriptionId).mockResolvedValue(null);
		vi.mocked(userRepository.applySubscriptionEvent).mockResolvedValue(true);
		applySubscriptionEvent = vi.mocked(userRepository.applySubscriptionEvent);
		service = new PaddleBillingService({ userRepository, paddleApiService: mockPaddleApiService() });
	});

	afterEach(() => vi.unstubAllEnvs());

	function delivery(headers: Record<string, string>) {
		const req = Object.assign(new PassThrough(), { headers });
		const event = {
			method: "POST",
			path: "/api/billing/webhook",
			node: { req },
			context: { container: { resolve: () => service } },
		};
		return { event, req };
	}

	it.each([
		["a declared length", true],
		["a chunked body", false],
	])("verifies a signed delivery sent with %s", async (_name, declared) => {
		const { bytes, signature } = signedDelivery();
		const { event, req } = delivery({
			"content-type": "application/json",
			"paddle-signature": signature,
			...(declared ? { "content-length": String(bytes.length) } : { "transfer-encoding": "chunked" }),
		});

		await bodyLimit(event);
		const handling = webhook(event);
		// Split inside "é" and inside "東", so a reader decoding chunk by chunk
		// would change the bytes the signature covers.
		const cafe = bytes.indexOf(Buffer.from("é")) + 1;
		const tokyo = bytes.indexOf(Buffer.from("東")) + 1;
		req.write(bytes.subarray(0, cafe));
		req.write(bytes.subarray(cafe, tokyo));
		req.end(bytes.subarray(tokyo));

		await expect(handling).resolves.toMatchObject({ Success: true });
		expect(applySubscriptionEvent).toHaveBeenCalledTimes(1);
	});

	it("still refuses a delivery whose bytes were changed", async () => {
		const { bytes, signature } = signedDelivery();
		const { event, req } = delivery({ "content-type": "application/json", "paddle-signature": signature, "content-length": String(bytes.length) });
		const tampered = Buffer.from(bytes);
		tampered[tampered.indexOf(Buffer.from("sub_01"))] = "S".charCodeAt(0);

		await bodyLimit(event);
		const handling = webhook(event);
		req.end(tampered);

		await expect(handling).rejects.toMatchObject({ statusCode: 401 });
		expect(applySubscriptionEvent).not.toHaveBeenCalled();
	});
});
