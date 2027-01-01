import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PaddleApiService } from "~~/app/utils/server/services/PaddleApiService";
import { PaddleApiError } from "~~/app/utils/server/services/interfaces/IPaddleApiService";

const LIVE_KEY = "pdl_live_apikey_abc";

const subscription = (id: string) => ({
	id,
	status: "active",
	customer_id: "ctm_1",
	created_at: "2026-12-01T00:00:00Z",
	custom_data: null,
	current_billing_period: null,
	scheduled_change: null,
});

const transaction = (overrides: Record<string, unknown> = {}) => ({
	id: "txn_1",
	status: "draft",
	customer_id: "ctm_1",
	subscription_id: null,
	items: [{ price: { id: "pri_1" }, quantity: 1 }],
	...overrides,
});

describe("PaddleApiService", () => {
	const fetchMock = vi.fn();
	const service = new PaddleApiService();

	const answer = (data: unknown, status = 200, hasMore = false) =>
		fetchMock.mockResolvedValueOnce(Response.json({ data, meta: { request_id: "r", pagination: { has_more: hasMore } } }, { status }));
	const refuse = (status: number, code: string) =>
		fetchMock.mockResolvedValueOnce(Response.json({ error: { type: "request_error", code, detail: "private detail" } }, { status }));
	const call = (index = 0) => {
		const [url, init] = fetchMock.mock.calls[index] as [string, RequestInit];
		return { url: new URL(url), method: init.method, headers: init.headers as Record<string, string>, body: init.body === undefined ? undefined : JSON.parse(init.body as string) };
	};

	beforeEach(() => {
		fetchMock.mockReset();
		vi.stubGlobal("fetch", fetchMock);
		vi.stubEnv("PADDLE_API_KEY", LIVE_KEY);
	});

	afterEach(() => {
		vi.unstubAllEnvs();
		vi.unstubAllGlobals();
	});

	it("calls the live API with the key and a pinned version", async () => {
		answer(transaction());
		await service.getTransaction("txn_1");
		expect(call().url.href).toBe("https://api.paddle.com/transactions/txn_1");
		expect(call().headers).toMatchObject({ "Authorization": `Bearer ${LIVE_KEY}`, "Paddle-Version": "1" });
	});

	it("calls the sandbox for a sandbox key", async () => {
		vi.stubEnv("PADDLE_API_KEY", "pdl_sdbx_apikey_abc");
		answer(transaction());
		await service.getTransaction("txn_1");
		expect(call().url.host).toBe("sandbox-api.paddle.com");
	});

	it("creates a transaction that names the account", async () => {
		answer(transaction(), 201);
		expect(await service.createTransaction({ CustomerId: "ctm_1", PriceId: "pri_1", UserId: 7 })).toEqual({
			Id: "txn_1", Status: "draft", CustomerId: "ctm_1", SubscriptionId: null, PriceIds: ["pri_1"],
		});
		expect(call()).toMatchObject({
			method: "POST",
			body: {
				items: [{ price_id: "pri_1", quantity: 1 }],
				customer_id: "ctm_1",
				collection_mode: "automatic",
				custom_data: { user_id: 7 },
			},
		});
	});

	it("lists the open subscriptions of several customers across pages", async () => {
		answer([subscription("sub_1")], 200, true);
		answer([subscription("sub_2")]);
		const found = await service.listOpenSubscriptions(["ctm_1", "ctm_2"]);
		expect(found.map(({ id }) => id)).toEqual(["sub_1", "sub_2"]);
		expect(Object.fromEntries(call(0).url.searchParams)).toEqual({ customer_id: "ctm_1,ctm_2", status: "active,trialing,past_due,paused", per_page: "200" });
		expect(call(1).url.searchParams.get("after")).toBe("sub_1");
	});

	it("never lists without a customer, which would list everybody's", async () => {
		expect(await service.listOpenSubscriptions([])).toEqual([]);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("refuses a subscription it can't read rather than leave it out", async () => {
		answer([{ ...subscription("sub_1"), scheduled_change: { action: "cancel", effective_at: "soon" } }]);
		await expect(service.listOpenSubscriptions(["ctm_1"])).rejects.toBeInstanceOf(PaddleApiError);
	});

	it("reads a 404 as none, and any other refusal as a failure", async () => {
		refuse(404, "not_found");
		expect(await service.getSubscription("sub_1")).toBeNull();
		refuse(403, "forbidden");
		await expect(service.getSubscription("sub_1")).rejects.toMatchObject({ statusCode: 403, paddleCode: "forbidden" });
	});

	it("keeps Paddle's detail out of the error, since it can quote what was sent", async () => {
		refuse(400, "invalid_field");
		const error = await service.getTransaction("txn_1").catch((thrown: Error) => thrown) as Error;
		expect(error.message).toBe("Paddle: get transaction failed (invalid_field)");
	});

	it("reports a network failure and an answer that isn't JSON", async () => {
		fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
		await expect(service.getTransaction("txn_1")).rejects.toMatchObject({ statusCode: null });
		fetchMock.mockResolvedValueOnce(new Response("<html>", { status: 200 }));
		await expect(service.getTransaction("txn_1")).rejects.toBeInstanceOf(PaddleApiError);
	});

	it("only counts a transaction as canceled when Paddle says it is", async () => {
		answer(transaction({ status: "canceled" }));
		await service.cancelTransaction("txn_1");
		expect(call()).toMatchObject({ method: "PATCH", body: { status: "canceled" } });
		answer(transaction({ status: "paid" }));
		await expect(service.cancelTransaction("txn_1")).rejects.toBeInstanceOf(PaddleApiError);
	});

	describe("findOrCreateCustomer", () => {
		it("creates the customer", async () => {
			answer({ id: "ctm_new" }, 201);
			expect(await service.findOrCreateCustomer("a+b@example.com")).toBe("ctm_new");
			expect(call()).toMatchObject({ method: "POST", body: { email: "a+b@example.com" } });
		});

		it("finds the one that exists, ignoring letter case, and takes no other row", async () => {
			refuse(409, "customer_already_exists");
			answer([{ id: "ctm_other", email: "b@example.com", status: "active" }, { id: "ctm_old", email: "A@Example.com", status: "active" }]);
			expect(await service.findOrCreateCustomer("a@example.com")).toBe("ctm_old");
			expect(call(1).url.searchParams.get("status")).toBe("active,archived");
			expect(fetchMock).toHaveBeenCalledTimes(2);
		});

		it("brings an archived customer back", async () => {
			refuse(409, "customer_already_exists");
			answer([{ id: "ctm_old", email: "a@example.com", status: "archived" }]);
			answer({ id: "ctm_old" });
			expect(await service.findOrCreateCustomer("a@example.com")).toBe("ctm_old");
			expect(call(2)).toMatchObject({ method: "PATCH", body: { status: "active" } });
		});

		it("fails when the existing customer can't be found", async () => {
			refuse(409, "customer_already_exists");
			answer([]);
			await expect(service.findOrCreateCustomer("a@example.com")).rejects.toBeInstanceOf(PaddleApiError);
		});
	});

	it("answers the portal's overview link, and only a web address", async () => {
		answer({ id: "cpls_1", urls: { general: { overview: "https://customer-portal.paddle.com/cpl_1?token=t" } } }, 201);
		expect(await service.createPortalSession("ctm_1")).toBe("https://customer-portal.paddle.com/cpl_1?token=t");
		expect(call().url.pathname).toBe("/customers/ctm_1/portal-sessions");
		answer({ urls: { general: { overview: "javascript:alert(1)" } } }, 201);
		await expect(service.createPortalSession("ctm_1")).rejects.toBeInstanceOf(PaddleApiError);
	});
});
