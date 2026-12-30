import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createHmac } from "node:crypto";
import { UserRepository } from "~~/app/utils/server/repositories/UserRepository";
import { AccountStillSubscribedError } from "~~/app/utils/server/services/interfaces/IUserService";
import { resolve } from "../helpers/container";
import { createUser } from "../helpers/factories";

/**
 * Complimentary plans through the real container: what a comp does to the
 * entitlement answer and to account deletion once the provider's own state is
 * in the row beside it.
 */
describe("billing service — complimentary plans", () => {
	const billingService = resolve("billingService");
	const userService = resolve("userService");
	const repository = new UserRepository();
	const DAY = 86_400_000;

	beforeEach(() => {
		vi.stubEnv("PADDLE_WEBHOOK_SECRET", "pdl_ntfset_integration");
	});

	afterEach(() => {
		vi.unstubAllEnvs();
	});

	async function cancelSubscription(userId: number, paidThrough: number) {
		await repository.applySubscriptionEvent(userId, {
			subscription_status: "canceled",
			paid_through: paidThrough,
			billing_customer_id: `ctm_${userId}`,
			billing_subscription_id: `sub_comp_${userId}`,
			billing_subscription_created_at: Date.now() - 60 * DAY,
			subscription_cancels_at: null,
			subscription_resumes_at: null,
			subscription_updated_at: Date.now() * 1000,
		});
	}

	it("keeps a comped account entitled after its own subscription lapses", async () => {
		const user = await createUser();
		await cancelSubscription(user.id, Date.now() - DAY);
		expect(await billingService.isEntitled(user.id)).toBe(false);

		expect(await billingService.grantComplimentary(user.id, null, "Early friend")).toMatchObject({ Status: "granted", ProviderStillBilling: false });

		expect(await billingService.isEntitled(user.id)).toBe(true);
		expect(await billingService.getSubscription(user.id)).toMatchObject({
			Status: "canceled",
			Complimentary: true,
			ComplimentaryUntil: null,
			Entitled: true,
		});
	});

	it("stops entitling once a time-limited comp is revoked", async () => {
		const user = await createUser();
		await billingService.grantComplimentary(user.id, Date.now() + 30 * DAY, "Support goodwill");
		expect(await billingService.isEntitled(user.id)).toBe(true);

		expect(await billingService.revokeComplimentary(user.id)).toBe("revoked");

		expect(await billingService.isEntitled(user.id)).toBe(false);
	});

	it("lets a comped account with no subscription be deleted", async () => {
		const user = await createUser();
		await billingService.grantComplimentary(user.id, null, "Existing account at billing launch");

		expect(await billingService.isStillBilling(user.id)).toBe(false);
		expect(await userService.deleteAccount(user.id)).toEqual({ AppleAccessRemains: false });
	});

	it("still refuses to delete a comped account whose subscription the provider keeps charging", async () => {
		const user = await createUser();
		await repository.applySubscriptionEvent(user.id, {
			subscription_status: "active",
			paid_through: Date.now() + 30 * DAY,
			billing_customer_id: `ctm_${user.id}`,
			billing_subscription_id: `sub_live_${user.id}`,
			billing_subscription_created_at: Date.now() - DAY,
			subscription_cancels_at: null,
			subscription_resumes_at: null,
			subscription_updated_at: Date.now() * 1000,
		});

		const outcome = await billingService.grantComplimentary(user.id, null, "Early friend");

		expect(outcome).toMatchObject({ Status: "granted", ProviderStillBilling: true });
		await expect(userService.deleteAccount(user.id)).rejects.toBeInstanceOf(AccountStillSubscribedError);
	});
});

/**
 * #289 (DAT-12): `custom_data.user_id` is whatever the checkout (or a
 * dashboard test event) stamped. One past `users.id`'s integer range used to
 * reach PostgreSQL and fail with 22003, a 500 the provider retried for days.
 */
describe("billing service — webhook with an out-of-range user_id", () => {
	const billingService = resolve("billingService");
	const SECRET = "pdl_ntfset_integration";

	beforeEach(() => {
		vi.stubEnv("PADDLE_WEBHOOK_SECRET", SECRET);
	});

	afterEach(() => {
		vi.unstubAllEnvs();
	});

	it("ignores the event instead of failing the lookup", async () => {
		const now = new Date().toISOString();
		const body = JSON.stringify({
			event_id: "evt_range",
			event_type: "subscription.activated",
			occurred_at: now,
			data: {
				id: `sub_range_${Date.now()}`,
				status: "active",
				customer_id: "ctm_range",
				created_at: now,
				custom_data: { user_id: 2_147_483_648 },
				current_billing_period: null,
				scheduled_change: null,
			},
		});
		const ts = Math.floor(Date.now() / 1000);
		const h1 = createHmac("sha256", SECRET).update(`${ts}:${body}`).digest("hex");

		await expect(billingService.handleWebhook(body, `ts=${ts};h1=${h1}`)).resolves.toMatchObject({ Status: "ignored" });
	});
});
