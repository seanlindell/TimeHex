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

	// Ordering keys are epoch microseconds; these two are an hour apart.
	const T1 = Date.parse("2026-09-26T10:00:00Z") * 1000;
	const T2 = Date.parse("2026-09-26T11:00:00Z") * 1000;
	const PERIOD_END = Date.parse("2026-10-26T10:00:00Z");
	const CREATED_OLD = Date.parse("2026-01-01T00:00:00Z");
	const CREATED_NEW = Date.parse("2026-09-01T00:00:00Z");

	function event(overrides: Partial<SubscriptionEventState> = {}): SubscriptionEventState {
		return {
			subscription_status: "active",
			paid_through: PERIOD_END,
			billing_customer_id: "ctm_01",
			billing_subscription_id: "sub_01",
			billing_subscription_created_at: CREATED_OLD,
			subscription_cancels_at: null,
			subscription_resumes_at: null,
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
			billing_subscription_created_at: string | null;
			subscription_cancels_at: string | null;
			subscription_resumes_at: string | null;
			subscription_updated_at: string | null;
		}>(sql`
			SELECT subscription_status, paid_through, billing_customer_id, billing_subscription_id,
				billing_subscription_created_at, subscription_cancels_at, subscription_resumes_at, subscription_updated_at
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
			billing_subscription_created_at: null,
			subscription_cancels_at: null,
			subscription_resumes_at: null,
			subscription_updated_at: null,
		});
		expect(await repository.getUserByBillingSubscriptionId("sub_nobody")).toBeNull();
	});

	it("applies the first event and makes the account findable by its subscription", async () => {
		const user = await createUser();

		expect(await repository.applySubscriptionEvent(user.id, event({ billing_subscription_id: `sub_${user.id}` }))).toBe(true);

		expect(await stored(user.id)).toEqual({
			subscription_status: "active",
			paid_through: String(PERIOD_END),
			billing_customer_id: "ctm_01",
			billing_subscription_id: `sub_${user.id}`,
			billing_subscription_created_at: String(CREATED_OLD),
			subscription_cancels_at: null,
			subscription_resumes_at: null,
			subscription_updated_at: String(T1),
		});
		expect((await repository.getUserByBillingSubscriptionId(`sub_${user.id}`))?.id).toBe(user.id);
	});

	it("drops an event older than the one already applied, and a redelivery of the same one", async () => {
		const user = await createUser();
		const sub = `sub_${user.id}`;
		await repository.applySubscriptionEvent(user.id, event({ billing_subscription_id: sub, subscription_updated_at: T2, subscription_status: "canceled" }));

		const late = await repository.applySubscriptionEvent(user.id, event({ billing_subscription_id: sub, subscription_updated_at: T1, subscription_status: "active" }));
		const again = await repository.applySubscriptionEvent(user.id, event({ billing_subscription_id: sub, subscription_updated_at: T2, subscription_status: "active" }));

		expect(late).toBe(false);
		expect(again).toBe(false);
		expect((await stored(user.id)).subscription_status).toBe("canceled");
	});

	it("records a scheduled cancellation and clears it when the customer withdraws it", async () => {
		const user = await createUser();
		const sub = `sub_${user.id}`;
		await repository.applySubscriptionEvent(user.id, event({ billing_subscription_id: sub, subscription_updated_at: T1, subscription_cancels_at: PERIOD_END }));
		expect((await stored(user.id)).subscription_cancels_at).toBe(String(PERIOD_END));

		await repository.applySubscriptionEvent(user.id, event({ billing_subscription_id: sub, subscription_updated_at: T2, subscription_cancels_at: null }));
		expect((await stored(user.id)).subscription_cancels_at).toBeNull();
	});

	it("keeps the paid-through instant when a cancellation carries no period", async () => {
		const user = await createUser();
		const sub = `sub_${user.id}`;
		await repository.applySubscriptionEvent(user.id, event({ billing_subscription_id: sub, subscription_updated_at: T1 }));

		await repository.applySubscriptionEvent(user.id, event({ billing_subscription_id: sub, subscription_updated_at: T2, subscription_status: "canceled", paid_through: null }));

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
		const sub = `sub_${user.id}`;
		await repository.applySubscriptionEvent(user.id, event({ billing_subscription_id: sub, subscription_updated_at: T2, subscription_status: "canceled", paid_through: null }));

		const applied = await repository.applySubscriptionEvent(user.id, event({ billing_subscription_id: sub, subscription_updated_at: T1, subscription_status: "active" }));

		const row = await stored(user.id);
		expect(applied).toBe(false);
		expect(row.subscription_status).toBe("canceled");
		expect(row.paid_through).toBe(String(PERIOD_END));
		expect(row.subscription_updated_at).toBe(String(T2));
	});

	it("never moves the paid-through date earlier", async () => {
		const user = await createUser();
		const sub = `sub_${user.id}`;
		await repository.applySubscriptionEvent(user.id, event({ billing_subscription_id: sub, subscription_updated_at: T1, paid_through: PERIOD_END }));

		await repository.applySubscriptionEvent(user.id, event({ billing_subscription_id: sub, subscription_updated_at: T2, paid_through: PERIOD_END - 1000 }));
		await repository.applySubscriptionEvent(user.id, event({ billing_subscription_id: sub, subscription_updated_at: T1 - 1, paid_through: PERIOD_END - 2000 }));

		expect((await stored(user.id)).paid_through).toBe(String(PERIOD_END));
	});

	it("ignores a subscription created before the one the account tracks, however new its event", async () => {
		// Subscription A runs; the customer starts B; A's scheduled
		// cancellation and its renewals keep arriving later. The account
		// must stay on B, and A's later period must not leak in.
		const user = await createUser();
		const subA = `sub_a_${user.id}`;
		const subB = `sub_b_${user.id}`;
		await repository.applySubscriptionEvent(user.id, event({ billing_subscription_id: subA, billing_subscription_created_at: CREATED_OLD, subscription_updated_at: T1 }));

		const tookOver = await repository.applySubscriptionEvent(user.id, event({ billing_subscription_id: subB, billing_subscription_created_at: CREATED_NEW, subscription_updated_at: T2 }));
		const unseated = await repository.applySubscriptionEvent(user.id, event({ billing_subscription_id: subA, billing_subscription_created_at: CREATED_OLD, subscription_updated_at: T2 + 1000, subscription_status: "canceled", paid_through: null }));
		const renewed = await repository.applySubscriptionEvent(user.id, event({ billing_subscription_id: subA, billing_subscription_created_at: CREATED_OLD, subscription_updated_at: T2 + 2000, subscription_status: "past_due", paid_through: PERIOD_END + 5000 }));

		const row = await stored(user.id);
		expect(tookOver).toBe(true);
		expect(unseated).toBe(false);
		expect(renewed).toBe(false);
		expect(row.billing_subscription_id).toBe(subB);
		expect(row.subscription_status).toBe("active");
		expect(row.subscription_updated_at).toBe(String(T2));
		expect(row.paid_through).toBe(String(PERIOD_END));
	});

	it("lets a newer subscription take over even when its event is older than the last one applied", async () => {
		// A renews at T2; B was created later than A but its event was
		// delivered late, at T1 — and it is B's cancellation, ahead of B's
		// activation. B is still the customer's newest subscription.
		const user = await createUser();
		const subA = `sub_a_${user.id}`;
		const subB = `sub_b_${user.id}`;
		await repository.applySubscriptionEvent(user.id, event({ billing_subscription_id: subA, billing_subscription_created_at: CREATED_OLD, subscription_updated_at: T2 }));

		const tookOver = await repository.applySubscriptionEvent(user.id, event({ billing_subscription_id: subB, billing_subscription_created_at: CREATED_NEW, subscription_updated_at: T1, subscription_status: "canceled", paid_through: null }));
		const activation = await repository.applySubscriptionEvent(user.id, event({ billing_subscription_id: subB, billing_subscription_created_at: CREATED_NEW, subscription_updated_at: T1 - 1000, subscription_status: "active", paid_through: PERIOD_END + 7000 }));

		const row = await stored(user.id);
		expect(tookOver).toBe(true);
		expect(activation).toBe(false);
		expect(row.billing_subscription_id).toBe(subB);
		expect(row.subscription_status).toBe("canceled");
		expect(row.subscription_updated_at).toBe(String(T1));
		expect(row.paid_through).toBe(String(PERIOD_END + 7000));
	});

	it("keeps a subscription with the account that already tracks it", async () => {
		const owner = await createUser();
		const other = await createUser();
		const sub = `sub_shared_${owner.id}`;
		await repository.applySubscriptionEvent(owner.id, event({ billing_subscription_id: sub }));

		const claimed = await repository.applySubscriptionEvent(other.id, event({ billing_subscription_id: sub, subscription_updated_at: T2 }));

		expect(claimed).toBe(false);
		expect((await stored(other.id)).billing_subscription_id).toBeNull();
		expect((await repository.getUserByBillingSubscriptionId(sub))?.id).toBe(owner.id);
	});

	it("touches nobody else's row", async () => {
		const user = await createUser();
		const other = await createUser();

		await repository.applySubscriptionEvent(user.id, event({ billing_subscription_id: `sub_${user.id}` }));

		expect((await stored(other.id)).subscription_status).toBeNull();
		expect(await repository.applySubscriptionEvent(999_999_999, event({ billing_subscription_id: "sub_nobody_home" }))).toBe(false);
	});
});

/**
 * Complimentary plans live in their own columns so that the billing webhook,
 * which rewrites the subscription columns on every event, can never grant or
 * remove one. That separation is a property of the SQL each method writes.
 */
describe("UserRepository complimentary plans", () => {
	const repository = new UserRepository();
	const SINCE = Date.parse("2026-11-01T00:00:00Z");
	const UNTIL = Date.parse("2027-11-01T00:00:00Z");

	async function comp(userId: number) {
		const rows = await query<{
			complimentary_since: string | null;
			complimentary_until: string | null;
			complimentary_reason: string | null;
		}>(sql`SELECT complimentary_since, complimentary_until, complimentary_reason FROM users WHERE id = ${userId}`);
		return rows[0]!;
	}

	it("stores a comp and reads it back on the account", async () => {
		const user = await createUser();

		expect(await repository.setComplimentary(user.id, {
			complimentary_since: SINCE,
			complimentary_until: UNTIL,
			complimentary_reason: "Support goodwill",
		})).toBe(true);

		const read = await repository.getUserById(user.id);
		expect(read).toMatchObject({ complimentary_since: SINCE, complimentary_until: UNTIL, complimentary_reason: "Support goodwill" });
	});

	it("reports an account that does not exist", async () => {
		expect(await repository.setComplimentary(999_999_999, {
			complimentary_since: SINCE,
			complimentary_until: null,
			complimentary_reason: "nobody",
		})).toBe(false);
	});

	it("clears a comp, and says when there was none to clear", async () => {
		const user = await createUser();
		await repository.setComplimentary(user.id, { complimentary_since: SINCE, complimentary_until: null, complimentary_reason: "launch" });

		expect(await repository.clearComplimentary(user.id)).toBe(true);
		expect(await comp(user.id)).toEqual({ complimentary_since: null, complimentary_until: null, complimentary_reason: null });
		expect(await repository.clearComplimentary(user.id)).toBe(false);
	});

	it("survives every subscription event, and the events survive it", async () => {
		const user = await createUser();
		const sub = `sub_comped_${user.id}`;
		await repository.setComplimentary(user.id, { complimentary_since: SINCE, complimentary_until: null, complimentary_reason: "launch" });

		const base = {
			paid_through: UNTIL,
			billing_customer_id: "ctm_01",
			billing_subscription_id: sub,
			billing_subscription_created_at: SINCE,
			subscription_cancels_at: null,
			subscription_resumes_at: null,
		};
		await repository.applySubscriptionEvent(user.id, { ...base, subscription_status: "active", subscription_updated_at: SINCE * 1000 + 1 });
		await repository.applySubscriptionEvent(user.id, { ...base, subscription_status: "canceled", paid_through: null, subscription_updated_at: SINCE * 1000 + 2 });

		expect(await comp(user.id)).toEqual({ complimentary_since: String(SINCE), complimentary_until: null, complimentary_reason: "launch" });

		// And granting or clearing a comp leaves the subscription state alone.
		await repository.clearComplimentary(user.id);
		const read = await repository.getUserById(user.id);
		expect(read).toMatchObject({ subscription_status: "canceled", paid_through: UNTIL, billing_subscription_id: sub });
	});

	it("grandfathers everyone without an open-ended comp, and leaves the open-ended ones as they were", async () => {
		const none = await createUser();
		const openEnded = await createUser();
		const limited = await createUser();
		const lapsed = await createUser();
		await repository.setComplimentary(openEnded.id, { complimentary_since: SINCE, complimentary_until: null, complimentary_reason: "early friend" });
		await repository.setComplimentary(limited.id, { complimentary_since: SINCE, complimentary_until: UNTIL, complimentary_reason: "support" });
		await repository.setComplimentary(lapsed.id, { complimentary_since: SINCE - 2000, complimentary_until: SINCE - 1000, complimentary_reason: "old" });
		const at = SINCE + 5000;

		const changed = await repository.grantOpenEndedComplimentaryToAll(at, "Existing account at billing launch");

		const launched = { complimentary_since: String(at), complimentary_until: null, complimentary_reason: "Existing account at billing launch" };
		expect(await comp(none.id)).toEqual(launched);
		expect(await comp(limited.id)).toEqual(launched);
		expect(await comp(lapsed.id)).toEqual(launched);
		expect(await comp(openEnded.id)).toEqual({ complimentary_since: String(SINCE), complimentary_until: null, complimentary_reason: "early friend" });
		expect(changed).toBeGreaterThanOrEqual(3);

		// Everyone now holds one, so a second sweep changes nothing.
		expect(await repository.grantOpenEndedComplimentaryToAll(at + 1, "again")).toBe(0);
	});
});
