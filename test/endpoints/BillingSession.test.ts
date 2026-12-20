import { beforeEach, describe, expect, it, vi } from "vitest";

// POST /api/billing/checkout and /portal (#133): who may call them, and what a
// refusal says.

const { authorizeRequestDetailed } = vi.hoisted(() => ({ authorizeRequestDetailed: vi.fn() }));
vi.mock("~/utils/authorizeRequest", () => ({ authorizeRequestDetailed, default: vi.fn() }));
vi.stubGlobal("defineEventHandler", (handler: unknown) => handler);
vi.stubGlobal("getClientIp", () => "203.0.113.9");

type Handler = (event: unknown) => Promise<{ Success: boolean; Message: string; ResponseObject: unknown }>;
const checkout = (await import("~~/server/api/billing/checkout.post")).default as unknown as Handler;
const portal = (await import("~~/server/api/billing/portal.post")).default as unknown as Handler;

const billingService = { openCheckout: vi.fn(), openPortal: vi.fn() };
const rateLimitService = { consume: vi.fn() };
const event = { context: { container: { resolve: (name: string) => ({ billingService, rateLimitService })[name] } } };

beforeEach(() => {
	vi.clearAllMocks();
	authorizeRequestDetailed.mockResolvedValue({ user: { id: 7 }, via: "session" });
	rateLimitService.consume.mockResolvedValue({ Allowed: true, RetryAfterSeconds: 0 });
	billingService.openCheckout.mockResolvedValue({ Status: "open", TransactionId: "txn_1" });
	billingService.openPortal.mockResolvedValue({ Status: "open", Url: "https://portal.example/x" });
});

describe.each([
	{ name: "checkout", handler: checkout, open: billingService.openCheckout, payload: { TransactionId: "txn_1" } },
	{ name: "portal", handler: portal, open: billingService.openPortal, payload: { Url: "https://portal.example/x" } },
])("POST /api/billing/$name", ({ handler, open, payload }) => {
	it("answers the signed-in account's own", async () => {
		expect(await handler(event)).toMatchObject({ Success: true, ResponseObject: payload });
		expect(open).toHaveBeenCalledWith(7);
	});

	it("refuses an API key, full access or not", async () => {
		authorizeRequestDetailed.mockResolvedValue({ user: { id: 7 }, via: "apiKey" });
		expect(await handler(event)).toMatchObject({ Success: false, ResponseObject: null });
		expect(open).not.toHaveBeenCalled();
	});

	it("spends the account's budget first", async () => {
		rateLimitService.consume.mockResolvedValue({ Allowed: false, RetryAfterSeconds: 60 });
		expect(await handler(event)).toMatchObject({ Success: false, Message: expect.stringContaining("Too many attempts") });
		expect(rateLimitService.consume).toHaveBeenCalledWith("billingSession", "7", "203.0.113.9");
		expect(open).not.toHaveBeenCalled();
	});

	it("says what went wrong when the provider is down", async () => {
		open.mockResolvedValue({ Status: "refused", Reason: "provider_unavailable" });
		expect(await handler(event)).toMatchObject({ Success: false, Message: expect.stringContaining("can't be reached"), ResponseObject: null });
	});
});
