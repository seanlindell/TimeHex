import { createHmac } from "node:crypto";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { PaddleBillingService } from "~~/app/utils/server/services/PaddleBillingService";
import type { IUserRepository } from "~~/app/utils/server/repositories/interfaces/IUserRepository";
import type { User } from "~~/shared/types/repository/User";
import { mockUserRepository } from "../helpers/mocks";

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
		subscription_cancels_at: null,
		subscription_resumes_at: null,
		subscription_updated_at: null,
		...overrides,
	};
}

type EventOverrides = {
	event_type?: string;
	occurred_at?: string;
	status?: string;
	custom_data?: Record<string, unknown> | null;
	current_billing_period?: { starts_at: string; ends_at: string } | null;
	id?: string;
	customer_id?: string;
	created_at?: string | null;
	scheduled_change?: { action: string; effective_at: string; resume_at?: string | null } | null;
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
		service = new PaddleBillingService({ userRepository });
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

	describe("getSubscription", () => {
		it("reads the status and the paid-through instant off the account", async () => {
			vi.mocked(userRepository.getUserById).mockResolvedValue(
				user({ subscription_status: "active", paid_through: 1_800_000_000_000 }),
			);

			expect(await service.getSubscription(7)).toEqual({ Status: "active", PaidThrough: 1_800_000_000_000, CancelsAt: null, ResumesAt: null });
		});

		it("reports a scheduled cancellation", async () => {
			vi.mocked(userRepository.getUserById).mockResolvedValue(
				user({ subscription_status: "active", paid_through: 1_800_000_000_000, subscription_cancels_at: 1_800_000_000_000 }),
			);

			expect(await service.getSubscription(7)).toEqual({ Status: "active", PaidThrough: 1_800_000_000_000, CancelsAt: 1_800_000_000_000, ResumesAt: null });
		});

		it("reports no subscription for an unknown account", async () => {
			vi.mocked(userRepository.getUserById).mockResolvedValue(null);

			expect(await service.getSubscription(99)).toEqual({ Status: null, PaidThrough: null, CancelsAt: null, ResumesAt: null });
		});

		it("reads every account as never subscribed while billing is off, whatever was stored", async () => {
			vi.stubEnv("PADDLE_WEBHOOK_SECRET", "");
			vi.mocked(userRepository.getUserById).mockResolvedValue(
				user({ subscription_status: "active", paid_through: 1_800_000_000_000 }),
			);

			expect(await service.getSubscription(7)).toEqual({ Status: null, PaidThrough: null, CancelsAt: null, ResumesAt: null });
			expect(userRepository.getUserById).not.toHaveBeenCalled();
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
