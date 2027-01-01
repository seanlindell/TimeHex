import { createHmac } from "node:crypto";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { PaddleBillingService } from "~~/app/utils/server/services/PaddleBillingService";
import type { IUserRepository } from "~~/app/utils/server/repositories/interfaces/IUserRepository";
import type { User } from "~~/shared/types/repository/User";
import { mockPaddleApiService, mockUserRepository } from "../helpers/mocks";

const SECRET = "pdl_ntfset_test_secret";
const NOW = Date.parse("2026-09-26T12:00:00Z");
const OCCURRED_AT = "2026-09-26T11:59:00.000000Z";
const PERIOD_END = "2026-10-26T11:59:00.000000Z";
const CREATED_AT = "2026-09-26T11:58:00.000000Z";

function user(overrides: Partial<User> = {}): User {
	return {
		id: 7,
		username: "sean",
		email: "sean@example.com",
		email_verified: true,
		password: "hashed",
		google_id: null,
		apple_id: null,
		suspended_until: null,
		subscription_status: null,
		paid_through: null,
		billing_customer_id: null,
		billing_subscription_id: null,
		billing_subscription_created_at: null,
		billing_checkout_customer_id: null,
		billing_checkout_transaction_id: null,
		subscription_cancels_at: null,
		subscription_resumes_at: null,
		subscription_updated_at: null,
		complimentary_since: null,
		complimentary_until: null,
		complimentary_reason: null,
		...overrides,
	};
}

type EventOverrides = {
	event_type?: string;
	occurred_at?: string;
	status?: string;
	custom_data?: Record<string, unknown> | null;
	current_billing_period?: { starts_at: unknown; ends_at: unknown } | null;
	id?: string;
	customer_id?: string;
	created_at?: string | null;
	scheduled_change?: { action: string; effective_at: unknown; resume_at?: unknown } | null;
};

function subscriptionEvent(overrides: EventOverrides = {}): string {
	return JSON.stringify({
		event_id: "evt_01",
		event_type: overrides.event_type ?? "subscription.activated",
		occurred_at: overrides.occurred_at ?? OCCURRED_AT,
		notification_id: "ntf_01",
		data: {
			id: overrides.id ?? "sub_01",
			status: overrides.status ?? "active",
			customer_id: overrides.customer_id ?? "ctm_01",
			created_at: overrides.created_at === undefined ? CREATED_AT : overrides.created_at,
			custom_data: overrides.custom_data === undefined ? { user_id: 7 } : overrides.custom_data,
			current_billing_period: overrides.current_billing_period === undefined
				? { starts_at: OCCURRED_AT, ends_at: PERIOD_END }
				: overrides.current_billing_period,
			scheduled_change: overrides.scheduled_change ?? null,
			next_billed_at: null,
			items: [],
		},
	});
}

function sign(body: string, options: { secret?: string; ts?: number; extraHashes?: string[] } = {}): string {
	const ts = options.ts ?? Math.floor(NOW / 1000);
	const h1 = createHmac("sha256", options.secret ?? SECRET).update(`${ts}:${body}`).digest("hex");
	const hashes = [...(options.extraHashes ?? []), h1].map((hash) => `h1=${hash}`).join(";");
	return `ts=${ts};${hashes}`;
}

describe("PaddleBillingService", () => {
	let userRepository: IUserRepository;
	let service: PaddleBillingService;

	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(NOW);
		vi.stubEnv("PADDLE_WEBHOOK_SECRET", SECRET);
		userRepository = mockUserRepository();
		service = new PaddleBillingService({ userRepository, paddleApiService: mockPaddleApiService() });
		vi.mocked(userRepository.getUserById).mockResolvedValue(user());
		vi.mocked(userRepository.getUserByBillingSubscriptionId).mockResolvedValue(null);
		vi.mocked(userRepository.applySubscriptionEvent).mockResolvedValue(true);
	});

	afterEach(() => {
		vi.unstubAllEnvs();
		vi.useRealTimers();
	});

	describe("isConfigured", () => {
		it("is true only when the webhook secret is set", () => {
			expect(service.isConfigured()).toBe(true);
			vi.stubEnv("PADDLE_WEBHOOK_SECRET", "   ");
			expect(service.isConfigured()).toBe(false);
		});
	});

	const noSubscription = { Status: null, PaidThrough: null, CancelsAt: null, ResumesAt: null };
	const notComped = { Complimentary: false, ComplimentaryUntil: null };

	describe("getSubscription", () => {
		it("reads the status and the paid-through instant off the account", async () => {
			vi.mocked(userRepository.getUserById).mockResolvedValue(
				user({ subscription_status: "active", paid_through: 1_800_000_000_000 }),
			);

			expect(await service.getSubscription(7)).toEqual({
				Status: "active",
				PaidThrough: 1_800_000_000_000,
				CancelsAt: null,
				ResumesAt: null,
				...notComped,
				Entitled: true,
			});
		});

		it("reports a scheduled cancellation", async () => {
			vi.mocked(userRepository.getUserById).mockResolvedValue(
				user({ subscription_status: "active", paid_through: 1_800_000_000_000, subscription_cancels_at: 1_800_000_000_000 }),
			);

			expect(await service.getSubscription(7)).toEqual({
				Status: "active",
				PaidThrough: 1_800_000_000_000,
				CancelsAt: 1_800_000_000_000,
				ResumesAt: null,
				...notComped,
				Entitled: true,
			});
		});

		it("reports no subscription, and no entitlement, for an unknown account", async () => {
			vi.mocked(userRepository.getUserById).mockResolvedValue(null);

			expect(await service.getSubscription(99)).toEqual({ ...noSubscription, ...notComped, Entitled: false });
		});

		it("reports an open-ended comp alongside the provider's state", async () => {
			vi.mocked(userRepository.getUserById).mockResolvedValue(
				user({ subscription_status: "canceled", paid_through: NOW - 1000, complimentary_since: NOW - 5000, complimentary_reason: "launch" }),
			);

			expect(await service.getSubscription(7)).toEqual({
				Status: "canceled",
				PaidThrough: NOW - 1000,
				CancelsAt: null,
				ResumesAt: null,
				Complimentary: true,
				ComplimentaryUntil: null,
				Entitled: true,
			});
		});

		it("reports when a time-limited comp ends", async () => {
			vi.mocked(userRepository.getUserById).mockResolvedValue(
				user({ complimentary_since: NOW - 5000, complimentary_until: NOW + 60_000, complimentary_reason: "support" }),
			);

			expect(await service.getSubscription(7)).toMatchObject({ Complimentary: true, ComplimentaryUntil: NOW + 60_000, Entitled: true });
		});

		it("reads every account as never subscribed, and entitled, while billing is off, whatever was stored", async () => {
			vi.stubEnv("PADDLE_WEBHOOK_SECRET", "");
			vi.mocked(userRepository.getUserById).mockResolvedValue(
				user({ subscription_status: "active", paid_through: 1_800_000_000_000 }),
			);

			expect(await service.getSubscription(7)).toEqual({ ...noSubscription, ...notComped, Entitled: true });
			expect(userRepository.getUserById).not.toHaveBeenCalled();
		});
	});

	describe("isEntitled", () => {
		const entitled = async (overrides: Partial<User>) => {
			vi.mocked(userRepository.getUserById).mockResolvedValue(user(overrides));
			return await service.isEntitled(7);
		};

		it("is true for every account while billing is off", async () => {
			vi.stubEnv("PADDLE_WEBHOOK_SECRET", "");

			expect(await entitled({})).toBe(true);
			expect(await entitled({ subscription_status: "canceled", paid_through: NOW - 1000 })).toBe(true);
		});

		it("is false for an account that never subscribed and has no comp", async () => {
			expect(await entitled({})).toBe(false);
		});

		it("is false for an account that does not exist", async () => {
			vi.mocked(userRepository.getUserById).mockResolvedValue(null);

			expect(await service.isEntitled(99)).toBe(false);
		});

		it("is true for a subscription the provider still bills, past due included", async () => {
			expect(await entitled({ subscription_status: "trialing" })).toBe(true);
			expect(await entitled({ subscription_status: "active", paid_through: NOW - 1000 })).toBe(true);
			expect(await entitled({ subscription_status: "past_due", paid_through: NOW - 1000 })).toBe(true);
		});

		it("keeps a canceled or paused subscription entitled until the end of what was paid for", async () => {
			expect(await entitled({ subscription_status: "canceled", paid_through: NOW + 1000 })).toBe(true);
			expect(await entitled({ subscription_status: "paused", paid_through: NOW + 1000 })).toBe(true);
			expect(await entitled({ subscription_status: "canceled", paid_through: NOW - 1000 })).toBe(false);
			expect(await entitled({ subscription_status: "paused", paid_through: NOW })).toBe(false);
			expect(await entitled({ subscription_status: "canceled", paid_through: null })).toBe(false);
		});

		it("is true under an open-ended comp, whatever the provider reports", async () => {
			const comp = { complimentary_since: NOW - 5000, complimentary_until: null, complimentary_reason: "launch" };

			expect(await entitled(comp)).toBe(true);
			expect(await entitled({ ...comp, subscription_status: "canceled", paid_through: NOW - 1000 })).toBe(true);
		});

		it("is true under a time-limited comp until it ends, and not after", async () => {
			const comp = { complimentary_since: NOW - 5000, complimentary_reason: "support" };

			expect(await entitled({ ...comp, complimentary_until: NOW + 1 })).toBe(true);
			expect(await entitled({ ...comp, complimentary_until: NOW })).toBe(false);
			expect(await entitled({ ...comp, complimentary_until: NOW - 1000, subscription_status: "active" })).toBe(true);
		});
	});

	describe("grantComplimentary", () => {
		beforeEach(() => {
			vi.mocked(userRepository.setComplimentary).mockResolvedValue(true);
		});

		it("stores an open-ended comp starting now, with the trimmed reason", async () => {
			const outcome = await service.grantComplimentary(7, null, "  Early friend  ");

			expect(outcome).toEqual({ Status: "granted", UserId: 7, Since: NOW, Until: null, ProviderStillBilling: false });
			expect(userRepository.setComplimentary).toHaveBeenCalledWith(7, {
				complimentary_since: NOW,
				complimentary_until: null,
				complimentary_reason: "Early friend",
			});
		});

		it("stores a time-limited comp", async () => {
			const outcome = await service.grantComplimentary(7, NOW + 86_400_000, "Support goodwill");

			expect(outcome).toMatchObject({ Status: "granted", Until: NOW + 86_400_000 });
			expect(userRepository.setComplimentary).toHaveBeenCalledWith(7, expect.objectContaining({ complimentary_until: NOW + 86_400_000 }));
		});

		it("refuses an end that is not in the future", async () => {
			expect(await service.grantComplimentary(7, NOW, "x")).toMatchObject({ Status: "invalid" });
			expect(await service.grantComplimentary(7, NOW - 1000, "x")).toMatchObject({ Status: "invalid" });
			expect(await service.grantComplimentary(7, Number.NaN, "x")).toMatchObject({ Status: "invalid" });
			expect(userRepository.setComplimentary).not.toHaveBeenCalled();
		});

		it("refuses an empty or overlong reason", async () => {
			expect(await service.grantComplimentary(7, null, "   ")).toMatchObject({ Status: "invalid" });
			expect(await service.grantComplimentary(7, null, "x".repeat(256))).toMatchObject({ Status: "invalid" });
			expect(userRepository.setComplimentary).not.toHaveBeenCalled();
		});

		it("reports an unknown account without writing", async () => {
			vi.mocked(userRepository.getUserById).mockResolvedValue(null);

			expect(await service.grantComplimentary(99, null, "x")).toEqual({ Status: "not_found" });
			expect(userRepository.setComplimentary).not.toHaveBeenCalled();
		});

		it("says when the account still has a subscription the provider will charge, even with billing off here", async () => {
			vi.stubEnv("PADDLE_WEBHOOK_SECRET", "");
			vi.mocked(userRepository.getUserById).mockResolvedValue(user({ subscription_status: "active" }));

			expect(await service.grantComplimentary(7, null, "x")).toMatchObject({ Status: "granted", ProviderStillBilling: true });
		});

		it("does not touch the subscription state", async () => {
			await service.grantComplimentary(7, null, "x");

			expect(userRepository.applySubscriptionEvent).not.toHaveBeenCalled();
		});
	});

	describe("revokeComplimentary", () => {
		it("reports a removed comp", async () => {
			vi.mocked(userRepository.clearComplimentary).mockResolvedValue(true);

			expect(await service.revokeComplimentary(7)).toBe("revoked");
		});

		it("tells an account without a comp from one that does not exist", async () => {
			vi.mocked(userRepository.clearComplimentary).mockResolvedValue(false);

			expect(await service.revokeComplimentary(7)).toBe("not_complimentary");

			vi.mocked(userRepository.getUserById).mockResolvedValue(null);
			expect(await service.revokeComplimentary(99)).toBe("not_found");
		});
	});

	describe("grandfatherAllAccounts", () => {
		it("grants every account an open-ended comp starting now and reports how many changed", async () => {
			vi.mocked(userRepository.grantOpenEndedComplimentaryToAll).mockResolvedValue(3);

			expect(await service.grandfatherAllAccounts(" Existing account at billing launch ")).toBe(3);
			expect(userRepository.grantOpenEndedComplimentaryToAll).toHaveBeenCalledWith(NOW, "Existing account at billing launch");
		});

		it("refuses an empty reason", async () => {
			await expect(service.grandfatherAllAccounts("  ")).rejects.toThrow();
			expect(userRepository.grantOpenEndedComplimentaryToAll).not.toHaveBeenCalled();
		});
	});

	describe("isStillBilling", () => {
		const stillBilling = async (overrides: Partial<User>) => {
			vi.mocked(userRepository.getUserById).mockResolvedValue(user(overrides));
			return await service.isStillBilling(7);
		};

		it("is true for a subscription the provider bills with no cancellation scheduled", async () => {
			expect(await stillBilling({ subscription_status: "trialing" })).toBe(true);
			expect(await stillBilling({ subscription_status: "active" })).toBe(true);
			expect(await stillBilling({ subscription_status: "past_due" })).toBe(true);
		});

		it("is false once the customer has scheduled the cancellation, though the status is still active", async () => {
			expect(await stillBilling({ subscription_status: "active", subscription_cancels_at: 1_800_000_000_000 })).toBe(false);
		});

		it("is false for a canceled, paused or absent subscription", async () => {
			expect(await stillBilling({ subscription_status: "canceled", paid_through: 1_800_000_000_000 })).toBe(false);
			expect(await stillBilling({ subscription_status: "paused" })).toBe(false);
			expect(await stillBilling({})).toBe(false);
		});

		it("is true for a paused subscription that is scheduled to resume", async () => {
			expect(await stillBilling({ subscription_status: "paused", subscription_resumes_at: 1_800_000_000_000 })).toBe(true);
		});

		it("is false while billing is off", async () => {
			vi.stubEnv("PADDLE_WEBHOOK_SECRET", "");

			expect(await stillBilling({ subscription_status: "active" })).toBe(false);
		});

		it("is false for a comped account with no subscription, so it can be deleted", async () => {
			expect(await stillBilling({ complimentary_since: NOW - 5000, complimentary_reason: "launch" })).toBe(false);
		});

		it("stays true for a comped account whose own subscription the provider still charges", async () => {
			expect(await stillBilling({
				complimentary_since: NOW - 5000,
				complimentary_reason: "launch",
				subscription_status: "active",
			})).toBe(true);
		});
	});

	describe("handleWebhook — signature", () => {
		it("rejects every delivery while the secret is unset, before looking at the body", async () => {
			vi.stubEnv("PADDLE_WEBHOOK_SECRET", "");
			const body = subscriptionEvent();

			const outcome = await service.handleWebhook(body, sign(body));

			expect(outcome).toMatchObject({ Status: "rejected", Code: "not_configured" });
			expect(userRepository.applySubscriptionEvent).not.toHaveBeenCalled();
		});

		it("rejects a missing header", async () => {
			expect(await service.handleWebhook(subscriptionEvent(), undefined)).toMatchObject({
				Status: "rejected",
				Code: "signature",
			});
		});

		it("rejects a header without ts or h1", async () => {
			expect(await service.handleWebhook(subscriptionEvent(), "h1=abc")).toMatchObject({ Status: "rejected", Code: "signature" });
			expect(await service.handleWebhook(subscriptionEvent(), "ts=123")).toMatchObject({ Status: "rejected", Code: "signature" });
			expect(await service.handleWebhook(subscriptionEvent(), "ts=abc;h1=abc")).toMatchObject({ Status: "rejected", Code: "signature" });
		});

		it("rejects a signature made with another secret", async () => {
			const body = subscriptionEvent();

			const outcome = await service.handleWebhook(body, sign(body, { secret: "pdl_ntfset_other" }));

			expect(outcome).toMatchObject({ Status: "rejected", Code: "signature", Reason: "Signature does not match" });
			expect(userRepository.applySubscriptionEvent).not.toHaveBeenCalled();
		});

		it("rejects a signature over a different body", async () => {
			const signed = subscriptionEvent();
			const tampered = subscriptionEvent({ custom_data: { user_id: 8 } });

			expect(await service.handleWebhook(tampered, sign(signed))).toMatchObject({ Status: "rejected", Code: "signature" });
		});

		it("rejects a timestamp too far from the server clock, in either direction", async () => {
			const body = subscriptionEvent();
			const past = Math.floor(NOW / 1000) - 5 * 60 - 1;
			const future = Math.floor(NOW / 1000) + 5 * 60 + 1;

			expect(await service.handleWebhook(body, sign(body, { ts: past }))).toMatchObject({ Status: "rejected", Code: "signature" });
			expect(await service.handleWebhook(body, sign(body, { ts: future }))).toMatchObject({ Status: "rejected", Code: "signature" });
		});

		it("accepts a timestamp inside the tolerance", async () => {
			const body = subscriptionEvent();

			expect(await service.handleWebhook(body, sign(body, { ts: Math.floor(NOW / 1000) - 5 * 60 }))).toMatchObject({ Status: "applied" });
		});

		it("accepts the delivery when any one h1 matches, as during a secret rotation", async () => {
			const body = subscriptionEvent();

			const outcome = await service.handleWebhook(body, sign(body, { extraHashes: ["00".repeat(32), "zz"] }));

			expect(outcome).toMatchObject({ Status: "applied" });
		});

		it("rejects a hash of the wrong length without throwing", async () => {
			const body = subscriptionEvent();
			const ts = Math.floor(NOW / 1000);

			expect(await service.handleWebhook(body, `ts=${ts};h1=abcd`)).toMatchObject({ Status: "rejected", Code: "signature" });
		});
	});

	describe("handleWebhook — body", () => {
		it("rejects a body that is not JSON", async () => {
			const body = "not json";

			expect(await service.handleWebhook(body, sign(body))).toMatchObject({ Status: "rejected", Code: "malformed" });
		});

		it("rejects a subscription event missing its identifiers", async () => {
			const body = JSON.stringify({ event_id: "evt", event_type: "subscription.updated", occurred_at: OCCURRED_AT, data: { status: "active" } });

			expect(await service.handleWebhook(body, sign(body))).toMatchObject({ Status: "rejected", Code: "malformed" });
		});

		it("rejects a subscription without a parseable created_at", async () => {
			const missing = subscriptionEvent({ created_at: null });
			const garbled = subscriptionEvent({ created_at: "recently" });

			expect(await service.handleWebhook(missing, sign(missing))).toMatchObject({ Status: "rejected", Code: "malformed" });
			expect(await service.handleWebhook(garbled, sign(garbled))).toMatchObject({ Status: "rejected", Code: "malformed" });
		});

		// #289 (DAT-12): an unreadable date used to be stored as no date,
		// clearing paid_through or a scheduled cancellation.
		it.each([
			["an unparseable scheduled_change.effective_at", { scheduled_change: { action: "cancel", effective_at: "not-a-valid-date", resume_at: null } }],
			["a missing scheduled_change.effective_at", { scheduled_change: { action: "cancel", effective_at: undefined } }],
			["an unparseable scheduled_change.resume_at", { scheduled_change: { action: "pause", effective_at: PERIOD_END, resume_at: "someday" } }],
			["an unparseable current_billing_period.ends_at", { current_billing_period: { starts_at: OCCURRED_AT, ends_at: "soon" } }],
			["a numeric current_billing_period.ends_at", { current_billing_period: { starts_at: OCCURRED_AT, ends_at: 1_800_000_000 } }],
		] as [string, EventOverrides][])("rejects %s instead of storing it as none", async (_label, overrides) => {
			const body = subscriptionEvent(overrides);

			expect(await service.handleWebhook(body, sign(body))).toMatchObject({ Status: "rejected", Code: "malformed" });
			expect(userRepository.applySubscriptionEvent).not.toHaveBeenCalled();
		});

		it("accepts a null billing period and a pause with no resume date", async () => {
			const body = subscriptionEvent({ current_billing_period: null, scheduled_change: { action: "pause", effective_at: PERIOD_END, resume_at: null } });

			expect(await service.handleWebhook(body, sign(body))).toMatchObject({ Status: "applied" });
		});

		it("rejects an unparseable occurred_at", async () => {
			const body = subscriptionEvent({ occurred_at: "yesterday" });

			expect(await service.handleWebhook(body, sign(body))).toMatchObject({ Status: "rejected", Code: "malformed" });
		});

		it("ignores events that are not about a subscription", async () => {
			const body = JSON.stringify({ event_id: "evt", event_type: "transaction.completed", occurred_at: OCCURRED_AT, data: { id: "txn_01" } });

			const outcome = await service.handleWebhook(body, sign(body));

			expect(outcome).toMatchObject({ Status: "ignored" });
			expect(userRepository.getUserById).not.toHaveBeenCalled();
			expect(userRepository.applySubscriptionEvent).not.toHaveBeenCalled();
		});

		it("ignores a status this instance does not know", async () => {
			const body = subscriptionEvent({ status: "hibernating" });

			expect(await service.handleWebhook(body, sign(body))).toMatchObject({ Status: "ignored" });
			expect(userRepository.applySubscriptionEvent).not.toHaveBeenCalled();
		});
	});

	describe("handleWebhook — applying", () => {
		it("stores the status, the period end and the provider ids against the stamped account", async () => {
			const body = subscriptionEvent();

			const outcome = await service.handleWebhook(body, sign(body));

			expect(outcome).toEqual({ Status: "applied", UserId: 7, EventType: "subscription.activated" });
			expect(userRepository.getUserById).toHaveBeenCalledWith(7);
			expect(userRepository.applySubscriptionEvent).toHaveBeenCalledWith(7, {
				subscription_status: "active",
				paid_through: Date.parse(PERIOD_END),
				billing_customer_id: "ctm_01",
				billing_subscription_id: "sub_01",
				billing_subscription_created_at: Date.parse(CREATED_AT),
				subscription_cancels_at: null,
				subscription_resumes_at: null,
				subscription_updated_at: Date.parse(OCCURRED_AT) * 1000,
			});
		});

		it("keeps the microseconds of occurred_at, so two events inside one millisecond still order", async () => {
			const first = subscriptionEvent({ occurred_at: "2026-09-26T11:59:00.123100Z" });
			const second = subscriptionEvent({ occurred_at: "2026-09-26T11:59:00.123900Z" });
			const coarse = subscriptionEvent({ occurred_at: "2026-09-26T11:59:00.5Z" });
			const plain = subscriptionEvent({ occurred_at: "2026-09-26T11:59:00Z" });

			await service.handleWebhook(first, sign(first));
			await service.handleWebhook(second, sign(second));
			await service.handleWebhook(coarse, sign(coarse));
			await service.handleWebhook(plain, sign(plain));

			const stamps = vi.mocked(userRepository.applySubscriptionEvent).mock.calls.map((call) => call[1].subscription_updated_at);
			expect(stamps).toEqual([
				Date.parse("2026-09-26T11:59:00.123Z") * 1000 + 100,
				Date.parse("2026-09-26T11:59:00.123Z") * 1000 + 900,
				Date.parse("2026-09-26T11:59:00.500Z") * 1000,
				Date.parse("2026-09-26T11:59:00.000Z") * 1000,
			]);
		});

		it("stores when a scheduled cancellation takes effect, and ignores other scheduled changes", async () => {
			const cancel = subscriptionEvent({ event_type: "subscription.updated", scheduled_change: { action: "cancel", effective_at: PERIOD_END } });
			await service.handleWebhook(cancel, sign(cancel));
			expect(userRepository.applySubscriptionEvent).toHaveBeenLastCalledWith(7, expect.objectContaining({
				subscription_status: "active",
				subscription_cancels_at: Date.parse(PERIOD_END),
			}));

			const pause = subscriptionEvent({ event_type: "subscription.updated", scheduled_change: { action: "pause", effective_at: PERIOD_END } });
			await service.handleWebhook(pause, sign(pause));
			expect(userRepository.applySubscriptionEvent).toHaveBeenLastCalledWith(7, expect.objectContaining({ subscription_cancels_at: null }));

			const withdrawn = subscriptionEvent({ event_type: "subscription.updated", scheduled_change: null });
			await service.handleWebhook(withdrawn, sign(withdrawn));
			expect(userRepository.applySubscriptionEvent).toHaveBeenLastCalledWith(7, expect.objectContaining({ subscription_cancels_at: null, subscription_resumes_at: null }));
		});

		it("stores when a paused subscription resumes, from a scheduled resume or a pause that lifts itself", async () => {
			const resume = subscriptionEvent({ event_type: "subscription.updated", status: "paused", scheduled_change: { action: "resume", effective_at: PERIOD_END } });
			await service.handleWebhook(resume, sign(resume));
			expect(userRepository.applySubscriptionEvent).toHaveBeenLastCalledWith(7, expect.objectContaining({
				subscription_status: "paused",
				subscription_resumes_at: Date.parse(PERIOD_END),
				subscription_cancels_at: null,
			}));

			const pauseThatLifts = subscriptionEvent({ event_type: "subscription.updated", scheduled_change: { action: "pause", effective_at: OCCURRED_AT, resume_at: PERIOD_END } });
			await service.handleWebhook(pauseThatLifts, sign(pauseThatLifts));
			expect(userRepository.applySubscriptionEvent).toHaveBeenLastCalledWith(7, expect.objectContaining({ subscription_resumes_at: Date.parse(PERIOD_END) }));
		});

		it("reads a user_id the checkout stamped as a string", async () => {
			const body = subscriptionEvent({ custom_data: { user_id: "7" } });

			await service.handleWebhook(body, sign(body));

			expect(userRepository.getUserById).toHaveBeenCalledWith(7);
			expect(userRepository.applySubscriptionEvent).toHaveBeenCalledWith(7, expect.anything());
		});

		it("finds the account by the subscription id when nothing is stamped", async () => {
			vi.mocked(userRepository.getUserByBillingSubscriptionId).mockResolvedValue(user({ id: 12, billing_subscription_id: "sub_01" }));
			const body = subscriptionEvent({ custom_data: null });

			const outcome = await service.handleWebhook(body, sign(body));

			expect(outcome).toMatchObject({ Status: "applied", UserId: 12 });
			expect(userRepository.getUserById).not.toHaveBeenCalled();
			expect(userRepository.getUserByBillingSubscriptionId).toHaveBeenCalledWith("sub_01");
		});

		it("keeps a tracked subscription with its account even when a later event stamps another", async () => {
			vi.mocked(userRepository.getUserByBillingSubscriptionId).mockResolvedValue(user({ id: 12, billing_subscription_id: "sub_01" }));
			const body = subscriptionEvent({ custom_data: { user_id: 7 } });

			const outcome = await service.handleWebhook(body, sign(body));

			expect(outcome).toMatchObject({ Status: "applied", UserId: 12 });
			expect(userRepository.getUserById).not.toHaveBeenCalled();
			expect(userRepository.applySubscriptionEvent).toHaveBeenCalledWith(12, expect.anything());
		});

		it("ignores the event when the stamped account no longer exists and nobody tracks the subscription", async () => {
			vi.mocked(userRepository.getUserById).mockResolvedValue(null);
			const body = subscriptionEvent({ custom_data: { user_id: 404 } });

			expect(await service.handleWebhook(body, sign(body))).toMatchObject({ Status: "ignored" });
			expect(userRepository.applySubscriptionEvent).not.toHaveBeenCalled();
		});

		it("does not treat a nonsensical user_id as an account", async () => {
			const body = subscriptionEvent({ custom_data: { user_id: -3 } });

			const outcome = await service.handleWebhook(body, sign(body));

			expect(outcome).toMatchObject({ Status: "ignored" });
			expect(userRepository.getUserById).not.toHaveBeenCalled();
		});

		// #289 (DAT-12): users.id is a PostgreSQL integer, and looking up a
		// larger id failed with 22003, a 500 the provider retried for days.
		it.each([2_147_483_648, "2147483648", Number.MAX_SAFE_INTEGER])("ignores a user_id past PostgreSQL's integer range (%j) without looking it up", async (userId) => {
			const body = subscriptionEvent({ custom_data: { user_id: userId } });

			const outcome = await service.handleWebhook(body, sign(body));

			expect(outcome).toMatchObject({ Status: "ignored" });
			expect(userRepository.getUserById).not.toHaveBeenCalled();
		});

		it("still looks up the largest id an integer column holds", async () => {
			const body = subscriptionEvent({ custom_data: { user_id: 2_147_483_647 } });

			await service.handleWebhook(body, sign(body));

			expect(userRepository.getUserById).toHaveBeenCalledWith(2_147_483_647);
		});

		it("ignores a subscription no account claims, so the provider stops redelivering it", async () => {
			vi.mocked(userRepository.getUserById).mockResolvedValue(null);
			const body = subscriptionEvent();

			const outcome = await service.handleWebhook(body, sign(body));

			expect(outcome).toMatchObject({ Status: "ignored" });
			expect(userRepository.applySubscriptionEvent).not.toHaveBeenCalled();
		});

		it("passes a null period end on cancellation so the stored paid-through survives", async () => {
			const body = subscriptionEvent({ event_type: "subscription.canceled", status: "canceled", current_billing_period: null });

			await service.handleWebhook(body, sign(body));

			expect(userRepository.applySubscriptionEvent).toHaveBeenCalledWith(7, expect.objectContaining({
				subscription_status: "canceled",
				paid_through: null,
			}));
		});

		it("keeps the period end on past_due, which Paddle still reports", async () => {
			const body = subscriptionEvent({ event_type: "subscription.past_due", status: "past_due" });

			await service.handleWebhook(body, sign(body));

			expect(userRepository.applySubscriptionEvent).toHaveBeenCalledWith(7, expect.objectContaining({
				subscription_status: "past_due",
				paid_through: Date.parse(PERIOD_END),
			}));
		});

		it("reports a delivery the repository did not apply as ignored", async () => {
			vi.mocked(userRepository.applySubscriptionEvent).mockResolvedValue(false);
			const body = subscriptionEvent();

			expect(await service.handleWebhook(body, sign(body))).toMatchObject({ Status: "ignored" });
		});
	});
});
