import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import { users } from "~~/shared/db/schema";
import { UserRepository } from "~~/app/utils/server/repositories/UserRepository";
import { AccountBillingUnconfirmedError, AccountStillSubscribedError } from "~~/app/utils/server/services/interfaces/IUserService";
import { resolve } from "../helpers/container";
import { createUser } from "../helpers/factories";

/**
 * Checkout and account deletion (#133) through the real container and database,
 * with `fetch` standing in for Paddle: a small fake that keeps customers,
 * transactions and subscriptions, and can be told to go down.
 */
class FakePaddle {
	customers = new Map<string, string>();
	transactions = new Map<string, { id: string; status: string; customer_id: string; subscription_id: string | null; custom_data: { user_id: number } }>();
	subscriptions = new Map<string, Record<string, unknown>>();
	down = false;
	requests = 0;
	/** Runs once, after the answer to the next request of this kind is decided. */
	after: { match: string; run: () => Promise<void> } | null = null;

	private static next = Date.now();
	private id = (prefix: string) => `${prefix}_${FakePaddle.next++}`;

	pay(transactionId: string): string {
		const transaction = this.transactions.get(transactionId)!;
		const id = this.id("sub");
		Object.assign(transaction, { status: "completed", subscription_id: id });
		this.subscriptions.set(id, {
			id, status: "active", customer_id: transaction.customer_id, created_at: new Date().toISOString(),
			custom_data: transaction.custom_data, current_billing_period: null, scheduled_change: null,
		});
		return id;
	}

	fetch = async (input: string, init: RequestInit): Promise<Response> => {
		this.requests++;
		if (this.down) throw new TypeError("fetch failed");
		const response = this.answer(new URL(input), init.method!, init.body ? JSON.parse(init.body as string) : {});
		const after = this.after;
		if (after && `${init.method} ${new URL(input).pathname}`.startsWith(after.match)) {
			this.after = null;
			await after.run();
		}
		return response;
	};

	private answer(url: URL, method: string, body: Record<string, never>): Response {
		const ok = (data: unknown) => Response.json({ data, meta: { pagination: { has_more: false } } });
		const refuse = (status: number, code: string) => Response.json({ error: { code } }, { status });
		const [, collection, id] = url.pathname.split("/");

		if (collection === "customers" && method === "POST") {
			if (this.customers.has(body.email!)) return refuse(409, "customer_already_exists");
			this.customers.set(body.email!, this.id("ctm"));
			return ok({ id: this.customers.get(body.email!) });
		}
		if (collection === "customers") {
			const email = url.searchParams.get("email")!;
			return ok([{ id: this.customers.get(email), email, status: "active" }]);
		}
		if (collection === "subscriptions") {
			if (id) return this.subscriptions.has(id) ? ok(this.subscriptions.get(id)) : refuse(404, "not_found");
			const owners = url.searchParams.get("customer_id")!.split(",");
			return ok([...this.subscriptions.values()].filter((item) => owners.includes(item.customer_id as string) && item.status !== "canceled"));
		}
		if (method === "POST") {
			const created = { id: this.id("txn"), status: "draft", customer_id: body.customer_id!, subscription_id: null, custom_data: body.custom_data! };
			this.transactions.set(created.id, created);
		}
		const transaction = id ? this.transactions.get(id) : [...this.transactions.values()].at(-1);
		if (!transaction) return refuse(404, "not_found");
		if (method === "PATCH") {
			if (transaction.status === "completed") return refuse(400, "transaction_immutable");
			transaction.status = "canceled";
		}
		return ok({ ...transaction, items: [{ price: { id: "pri_1" } }] });
	}
}

describe("checkout and account deletion against a fake Paddle", () => {
	const billingService = resolve("billingService");
	const userService = resolve("userService");
	const repository = new UserRepository();
	let paddle: FakePaddle;

	async function verifiedUser() {
		const user = await createUser();
		await getDb().update(users).set({ email_verified: true }).where(eq(users.id, user.id));
		return user;
	}

	async function checkout(userId: number): Promise<string> {
		const outcome = await billingService.openCheckout(userId);
		if (outcome.Status !== "open") throw new Error(`refused: ${outcome.Reason}`);
		return outcome.TransactionId;
	}

	beforeEach(() => {
		paddle = new FakePaddle();
		vi.stubGlobal("fetch", paddle.fetch);
		vi.stubEnv("PADDLE_WEBHOOK_SECRET", "pdl_ntfset_integration");
		vi.stubEnv("PADDLE_API_KEY", "pdl_sdbx_apikey_x");
		vi.stubEnv("PADDLE_CLIENT_TOKEN", "test_x");
		vi.stubEnv("PADDLE_PRICE_ID", "pri_1");
		vi.spyOn(console, "error").mockImplementation(() => undefined);
	});

	afterEach(() => {
		vi.unstubAllEnvs();
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it("stamps the account on the transaction and gives the same one back until it is paid", async () => {
		const user = await verifiedUser();
		const first = await checkout(user.id);
		expect(await checkout(user.id)).toBe(first);
		expect(paddle.transactions.get(first)!.custom_data).toEqual({ user_id: user.id });

		paddle.pay(first);
		expect(await billingService.openCheckout(user.id)).toEqual({ Status: "refused", Reason: "already_subscribed" });
	});

	it("leaves one payable transaction when two checkouts are opened at once", async () => {
		const user = await verifiedUser();
		const opened = await Promise.all([checkout(user.id), checkout(user.id), checkout(user.id)]);
		const payable = [...paddle.transactions.values()].filter(({ status }) => status === "draft").map(({ id }) => id);
		expect(payable).toHaveLength(1);
		expect(new Set(opened)).toEqual(new Set(payable));
	});

	it("lets one account claim a customer, and only with its address verified", async () => {
		const [owner, other] = [await verifiedUser(), await verifiedUser()];
		const customerId = `ctm_claim_${owner.id}`;
		expect(await repository.claimCheckoutCustomer(owner.id, customerId, "someone@else.example")).toBe(false);
		expect(await repository.claimCheckoutCustomer(owner.id, customerId, owner.email)).toBe(true);
		expect(await repository.claimCheckoutCustomer(owner.id, customerId, owner.email)).toBe(true);
		expect(await repository.claimCheckoutCustomer(other.id, customerId, other.email)).toBe(false);

		const unverified = await createUser();
		await getDb().update(users).set({ email_verified: false }).where(eq(users.id, unverified.id));
		expect(await repository.claimCheckoutCustomer(unverified.id, `ctm_${unverified.id}`, unverified.email)).toBe(false);
	});

	it("refuses to delete an account that has paid and whose webhook has not arrived (3.1)", async () => {
		const user = await verifiedUser();
		paddle.pay(await checkout(user.id));
		await expect(userService.deleteAccount(user.id)).rejects.toBeInstanceOf(AccountStillSubscribedError);
		expect(await repository.getUserById(user.id)).not.toBeNull();
	});

	it("refuses while an older subscription is live behind a canceled one (4.1)", async () => {
		const user = await verifiedUser();
		const older = paddle.pay(await checkout(user.id));
		const customer = paddle.subscriptions.get(older)!.customer_id as string;
		await repository.applySubscriptionEvent(user.id, {
			subscription_status: "canceled",
			paid_through: null,
			billing_customer_id: customer,
			billing_subscription_id: `sub_newer_${user.id}`,
			billing_subscription_created_at: Date.now(),
			subscription_cancels_at: null,
			subscription_resumes_at: null,
			subscription_updated_at: Date.now() * 1000,
		});
		expect(await billingService.isStillBilling(user.id)).toBe(false);
		await expect(userService.deleteAccount(user.id)).rejects.toBeInstanceOf(AccountStillSubscribedError);

		paddle.subscriptions.get(older)!.status = "canceled";
		expect(await userService.deleteAccount(user.id)).toEqual({ AppleAccessRemains: false });
	});

	it("cancels an open checkout along with the account", async () => {
		const user = await verifiedUser();
		const opened = await checkout(user.id);
		expect(await userService.deleteAccount(user.id)).toEqual({ AppleAccessRemains: false });
		expect(paddle.transactions.get(opened)!.status).toBe("canceled");
	});

	it("keeps the whole account when a checkout is opened while it is being deleted", async () => {
		const user = await verifiedUser();
		const first = await checkout(user.id);
		// Right after Paddle has canceled the first one for the deletion, the
		// owner presses Subscribe in another tab.
		paddle.after = { match: "PATCH /transactions/", run: async () => { await checkout(user.id); } };
		await expect(userService.deleteAccount(user.id)).rejects.toBeInstanceOf(AccountBillingUnconfirmedError);
		const row = await repository.getUserById(user.id);
		expect(row?.billing_checkout_transaction_id).not.toBe(first);
		expect(await resolve("settingsRepository").getSettingsByUserId(user.id)).not.toBeNull();
	});

	it("waits for Paddle to come back, but only for an account it may know", async () => {
		const [buyer, never] = [await verifiedUser(), await verifiedUser()];
		await checkout(buyer.id);
		paddle.down = true;
		const asked = paddle.requests;

		expect(await userService.deleteAccount(never.id)).toEqual({ AppleAccessRemains: false });
		expect(paddle.requests).toBe(asked);

		await expect(userService.deleteAccount(buyer.id)).rejects.toBeInstanceOf(AccountBillingUnconfirmedError);
		paddle.down = false;
		expect(await userService.deleteAccount(buyer.id)).toEqual({ AppleAccessRemains: false });
	});
});
