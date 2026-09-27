import { describe, it, expect } from "vitest";
import { sql } from "drizzle-orm";
import { UserRepository } from "~~/app/utils/server/repositories/UserRepository";
import type { SubscriptionEventState } from "~~/app/utils/server/repositories/interfaces/IUserRepository";
import { createUser } from "../helpers/factories";
import { query } from "../helpers/database";

/**
 * The billing webhook's ordering guard is one conditional UPDATE, so whether a
 * late or duplicate delivery can overwrite newer state is a question for
 * PostgreSQL, not for a mock.
 */
describe("UserRepository.applySubscriptionEvent", () => {
	const repository = new UserRepository();

	const T1 = Date.parse("2026-09-26T10:00:00Z");
	const T2 = Date.parse("2026-09-26T11:00:00Z");
	const PERIOD_END = Date.parse("2026-10-26T10:00:00Z");

	function event(overrides: Partial<SubscriptionEventState> = {}): SubscriptionEventState {
		return {
			subscription_status: "active",
			paid_through: PERIOD_END,
			billing_customer_id: "ctm_01",
			billing_subscription_id: "sub_01",
			subscription_updated_at: T1,
			...overrides,
		};
	}

	async function stored(userId: number) {
		const rows = await query<{
			subscription_status: string | null;
			paid_through: string | null;
			billing_customer_id: string | null;
			billing_subscription_id: string | null;
			subscription_updated_at: string | null;
		}>(sql`
			SELECT subscription_status, paid_through, billing_customer_id, billing_subscription_id, subscription_updated_at
			FROM users WHERE id = ${userId}
		`);
		return rows[0]!;
	}

	it("starts every account with no subscription", async () => {
		const user = await createUser();

		expect(await stored(user.id)).toEqual({
			subscription_status: null,
			paid_through: null,
			billing_customer_id: null,
			billing_subscription_id: null,
			subscription_updated_at: null,
		});
		expect(await repository.getUserByBillingSubscriptionId("sub_nobody")).toBeNull();
	});

	it("applies the first event and makes the account findable by its subscription", async () => {
		const user = await createUser();

		expect(await repository.applySubscriptionEvent(user.id, event({ billing_subscription_id: `sub_${user.id}` }), true)).toBe(true);

		expect(await stored(user.id)).toEqual({
			subscription_status: "active",
			paid_through: String(PERIOD_END),
			billing_customer_id: "ctm_01",
			billing_subscription_id: `sub_${user.id}`,
			subscription_updated_at: String(T1),
		});
		expect((await repository.getUserByBillingSubscriptionId(`sub_${user.id}`))?.id).toBe(user.id);
	});

	it("drops an event older than the one already applied, and a redelivery of the same one", async () => {
		const user = await createUser();
		await repository.applySubscriptionEvent(user.id, event({ subscription_updated_at: T2, subscription_status: "canceled" }), false);

		const late = await repository.applySubscriptionEvent(user.id, event({ subscription_updated_at: T1, subscription_status: "active" }), true);
		const again = await repository.applySubscriptionEvent(user.id, event({ subscription_updated_at: T2, subscription_status: "active" }), true);

		expect(late).toBe(false);
		expect(again).toBe(false);
		expect((await stored(user.id)).subscription_status).toBe("canceled");
	});

	it("keeps the paid-through instant when a cancellation carries no period", async () => {
		const user = await createUser();
		await repository.applySubscriptionEvent(user.id, event({ subscription_updated_at: T1 }), true);

		await repository.applySubscriptionEvent(user.id, event({ subscription_updated_at: T2, subscription_status: "canceled", paid_through: null }), false);

		const row = await stored(user.id);
		expect(row.subscription_status).toBe("canceled");
		expect(row.paid_through).toBe(String(PERIOD_END));
		expect(row.subscription_updated_at).toBe(String(T2));
	});

	it("fills a paid-through date an older event carries when the newer one had none", async () => {
		// Paddle promises no order: the cancellation (no period) can land
		// before the activation (with one). The activation loses on age, but
		// the date it carries is still the truth about what was paid.
		const user = await createUser();
		await repository.applySubscriptionEvent(user.id, event({ subscription_updated_at: T2, subscription_status: "canceled", paid_through: null }), false);

		const applied = await repository.applySubscriptionEvent(user.id, event({ subscription_updated_at: T1, subscription_status: "active" }), true);

		const row = await stored(user.id);
		expect(applied).toBe(false);
		expect(row.subscription_status).toBe("canceled");
		expect(row.paid_through).toBe(String(PERIOD_END));
		expect(row.subscription_updated_at).toBe(String(T2));
	});

	it("never moves the paid-through date earlier", async () => {
		const user = await createUser();
		await repository.applySubscriptionEvent(user.id, event({ subscription_updated_at: T1, paid_through: PERIOD_END }), true);

		await repository.applySubscriptionEvent(user.id, event({ subscription_updated_at: T2, paid_through: PERIOD_END - 1000 }), true);
		await repository.applySubscriptionEvent(user.id, event({ subscription_updated_at: T1 - 1, billing_subscription_id: "sub_01", paid_through: PERIOD_END - 2000 }), true);

		expect((await stored(user.id)).paid_through).toBe(String(PERIOD_END));
	});

	it("ignores an older event that names a subscription the account does not track", async () => {
		const user = await createUser();
		await repository.applySubscriptionEvent(user.id, event({ subscription_updated_at: T2, billing_subscription_id: "sub_new" }), true);

		const stale = await repository.applySubscriptionEvent(user.id, event({ subscription_updated_at: T1, billing_subscription_id: "sub_old", paid_through: PERIOD_END + 1000 }), true);

		const row = await stored(user.id);
		expect(stale).toBe(false);
		expect(row.billing_subscription_id).toBe("sub_new");
		expect(row.paid_through).toBe(String(PERIOD_END));
	});

	it("lets a newer subscription the provider bills take over, but not an old one's cancellation", async () => {
		// Subscription A runs; the customer starts B; A's scheduled
		// cancellation fires later. The account must stay on B.
		const user = await createUser();
		await repository.applySubscriptionEvent(user.id, event({ subscription_updated_at: T1, billing_subscription_id: "sub_a" }), true);

		const tookOver = await repository.applySubscriptionEvent(user.id, event({ subscription_updated_at: T2, billing_subscription_id: "sub_b", billing_customer_id: "ctm_01" }), true);
		const unseated = await repository.applySubscriptionEvent(user.id, event({ subscription_updated_at: T2 + 1000, billing_subscription_id: "sub_a", subscription_status: "canceled", paid_through: null }), false);

		const row = await stored(user.id);
		expect(tookOver).toBe(true);
		expect(unseated).toBe(false);
		expect(row.billing_subscription_id).toBe("sub_b");
		expect(row.subscription_status).toBe("active");
		expect(row.subscription_updated_at).toBe(String(T2));
	});

	it("touches nobody else's row", async () => {
		const user = await createUser();
		const other = await createUser();

		await repository.applySubscriptionEvent(user.id, event({ billing_subscription_id: `sub_${user.id}` }), true);

		expect((await stored(other.id)).subscription_status).toBeNull();
		expect(await repository.applySubscriptionEvent(999_999_999, event(), true)).toBe(false);
	});
});
