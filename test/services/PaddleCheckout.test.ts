import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PaddleBillingService } from "~~/app/utils/server/services/PaddleBillingService";
import { PaddleApiError, type IPaddleApiService, type PaddleTransaction } from "~~/app/utils/server/services/interfaces/IPaddleApiService";
import type { IUserRepository } from "~~/app/utils/server/repositories/interfaces/IUserRepository";
import type { PaddleSubscription } from "~~/app/utils/server/paddleSubscription";
import type { User } from "~~/shared/types/repository/User";
import { mockPaddleApiService, mockUserRepository } from "../helpers/mocks";

/** The half of PaddleBillingService that talks to Paddle (#133): checkout, portal, and the check before an account is deleted. */

const DAY = 86_400_000;

const user = (overrides: Partial<User> = {}) => ({
	id: 7,
	email: "sean@example.com",
	email_verified: true,
	subscription_status: null,
	paid_through: null,
	billing_customer_id: null,
	billing_subscription_id: null,
	billing_checkout_customer_id: null,
	billing_checkout_transaction_id: null,
	subscription_cancels_at: null,
	subscription_resumes_at: null,
	subscription_updated_at: null,
	complimentary_since: null,
	complimentary_until: null,
	...overrides,
}) as User;

const transaction = (overrides: Partial<PaddleTransaction> = {}): PaddleTransaction => ({
	Id: "txn_1", Status: "ready", CustomerId: "ctm_1", SubscriptionId: null, PriceIds: ["pri_1"], ...overrides,
});

const subscription = (overrides: Partial<PaddleSubscription> = {}): PaddleSubscription => ({
	id: "sub_1",
	status: "active",
	customer_id: "ctm_1",
	created_at: "2026-12-01T00:00:00Z",
	custom_data: { user_id: 7 },
	current_billing_period: null,
	scheduled_change: null,
	...overrides,
});

const cancelScheduled = { action: "cancel", effective_at: "2027-12-01T00:00:00Z", resume_at: null };
const outage = () => new PaddleApiError("list subscriptions", 503, null);

describe("PaddleBillingService with Paddle's API", () => {
	let users: IUserRepository;
	let paddle: IPaddleApiService;
	let service: PaddleBillingService;

	const given = (overrides: Partial<User>) => vi.mocked(users.getUserById).mockResolvedValue(user(overrides));

	beforeEach(() => {
		vi.stubEnv("PADDLE_WEBHOOK_SECRET", "pdl_ntfset_x");
		vi.stubEnv("PADDLE_API_KEY", "pdl_sdbx_apikey_x");
		vi.stubEnv("PADDLE_CLIENT_TOKEN", "test_x");
		vi.stubEnv("PADDLE_PRICE_ID", "pri_1");
		vi.spyOn(console, "error").mockImplementation(() => undefined);
		vi.spyOn(console, "warn").mockImplementation(() => undefined);
		users = mockUserRepository();
		paddle = mockPaddleApiService();
		service = new PaddleBillingService({ userRepository: users, paddleApiService: paddle });
		given({});
		vi.mocked(paddle.findOrCreateCustomer).mockResolvedValue("ctm_1");
		vi.mocked(paddle.createTransaction).mockResolvedValue(transaction({ Id: "txn_new", Status: "draft" }));
	});

	afterEach(() => {
		vi.unstubAllEnvs();
		vi.restoreAllMocks();
	});

	describe("getConfig", () => {
		it("opens the checkout when everything is set", () => {
			expect(service.getConfig()).toEqual({ Enabled: true, CheckoutOpen: true, PortalOpen: true, ClientToken: "test_x", Sandbox: true });
		});

		it.each(["PADDLE_WEBHOOK_SECRET", "PADDLE_API_KEY", "PADDLE_CLIENT_TOKEN", "PADDLE_PRICE_ID"])("keeps it closed without %s", (name) => {
			vi.stubEnv(name, " ");
			expect(service.getConfig()).toMatchObject({ CheckoutOpen: false, ClientToken: null, Enabled: name !== "PADDLE_WEBHOOK_SECRET" });
		});

		it("keeps it closed when the key and the token are for different environments", () => {
			vi.stubEnv("PADDLE_CLIENT_TOKEN", "live_x");
			expect(service.getConfig()).toMatchObject({ CheckoutOpen: false, PortalOpen: true });
		});
	});

	describe("openCheckout", () => {
		it("claims the customer, makes a transaction for the account, and stores it", async () => {
			expect(await service.openCheckout(7)).toEqual({ Status: "open", TransactionId: "txn_new" });

			expect(users.claimCheckoutCustomer).toHaveBeenCalledWith(7, "ctm_1", "sean@example.com");
			expect(paddle.createTransaction).toHaveBeenCalledWith({ CustomerId: "ctm_1", PriceId: "pri_1", UserId: 7 });
			expect(users.replaceCheckoutTransaction).toHaveBeenCalledWith(7, null, "txn_new");
		});

		it.each([
			["active", {}],
			["trialing", {}],
			["past_due", {}],
			["active and set to cancel", { subscription_status: "active", subscription_cancels_at: 1 }],
			["paused", {}],
		] as const)("refuses on a stored subscription that is %s, without asking Paddle", async (name, overrides) => {
			given({ subscription_status: name as User["subscription_status"], ...overrides });
			expect(await service.openCheckout(7)).toEqual({ Status: "refused", Reason: "already_subscribed" });
			expect(paddle.createTransaction).not.toHaveBeenCalled();
		});

		it("lets a canceled account subscribe again", async () => {
			given({ subscription_status: "canceled", billing_subscription_id: "sub_1", billing_customer_id: "ctm_1", billing_checkout_customer_id: "ctm_1" });
			vi.mocked(paddle.getSubscription).mockResolvedValue(subscription({ status: "canceled" }));
			expect(await service.openCheckout(7)).toMatchObject({ Status: "open" });
			expect(paddle.findOrCreateCustomer).not.toHaveBeenCalled();
		});

		it("refuses when Paddle has a subscription no webhook has reported", async () => {
			given({ billing_checkout_customer_id: "ctm_1", billing_checkout_transaction_id: "txn_1" });
			vi.mocked(paddle.getTransaction).mockResolvedValue(transaction({ Status: "completed", SubscriptionId: "sub_1" }));
			vi.mocked(paddle.listOpenSubscriptions).mockResolvedValue([subscription()]);
			expect(await service.openCheckout(7)).toEqual({ Status: "refused", Reason: "already_subscribed" });
		});

		it("finds the subscription of a customer that existed before the account", async () => {
			vi.mocked(paddle.listOpenSubscriptions).mockResolvedValue([subscription({ status: "paused", custom_data: { user_id: 3 } })]);
			expect(await service.openCheckout(7)).toEqual({ Status: "refused", Reason: "already_subscribed" });
			expect(paddle.listOpenSubscriptions).toHaveBeenCalledWith(["ctm_1"]);
			expect(paddle.createTransaction).not.toHaveBeenCalled();
		});

		it("refuses while the last payment is being processed", async () => {
			given({ billing_checkout_customer_id: "ctm_1", billing_checkout_transaction_id: "txn_1" });
			vi.mocked(paddle.getTransaction).mockResolvedValue(transaction({ Status: "paid" }));
			expect(await service.openCheckout(7)).toEqual({ Status: "refused", Reason: "payment_processing" });
		});

		it("gives an unpaid checkout back instead of making a second one", async () => {
			given({ billing_checkout_customer_id: "ctm_1", billing_checkout_transaction_id: "txn_1" });
			vi.mocked(paddle.getTransaction).mockResolvedValue(transaction());
			expect(await service.openCheckout(7)).toEqual({ Status: "open", TransactionId: "txn_1" });
			expect(paddle.createTransaction).not.toHaveBeenCalled();
		});

		it("cancels an unpaid checkout for an old price before making a new one", async () => {
			given({ billing_checkout_customer_id: "ctm_1", billing_checkout_transaction_id: "txn_1" });
			vi.mocked(paddle.getTransaction).mockResolvedValue(transaction({ PriceIds: ["pri_old"] }));
			expect(await service.openCheckout(7)).toEqual({ Status: "open", TransactionId: "txn_new" });
			expect(paddle.cancelTransaction).toHaveBeenCalledWith("txn_1");
			expect(users.replaceCheckoutTransaction).toHaveBeenCalledWith(7, "txn_1", "txn_new");
		});

		it("cancels its own transaction when another checkout won, and opens that one", async () => {
			vi.mocked(users.replaceCheckoutTransaction).mockResolvedValue(false);
			vi.mocked(users.getUserById).mockResolvedValueOnce(user()).mockResolvedValueOnce(user({ billing_checkout_transaction_id: "txn_winner" }));
			expect(await service.openCheckout(7)).toEqual({ Status: "open", TransactionId: "txn_winner" });
			expect(paddle.cancelTransaction).toHaveBeenCalledWith("txn_new");
		});

		it("cancels its transaction when the account was deleted meanwhile", async () => {
			vi.mocked(users.replaceCheckoutTransaction).mockResolvedValue(false);
			vi.mocked(users.getUserById).mockResolvedValueOnce(user()).mockResolvedValueOnce(null);
			expect(await service.openCheckout(7)).toEqual({ Status: "refused", Reason: "not_found" });
			expect(paddle.cancelTransaction).toHaveBeenCalledWith("txn_new");
		});

		it("needs a verified address, whose customer it may find", async () => {
			given({ email_verified: false });
			expect(await service.openCheckout(7)).toEqual({ Status: "refused", Reason: "email_unverified" });
			expect(paddle.findOrCreateCustomer).not.toHaveBeenCalled();
		});

		it("refuses a customer another account has claimed", async () => {
			vi.mocked(users.claimCheckoutCustomer).mockResolvedValue(false);
			expect(await service.openCheckout(7)).toEqual({ Status: "refused", Reason: "customer_taken" });
			expect(paddle.createTransaction).not.toHaveBeenCalled();
		});

		it("doesn't sell to an account with an endless comp, but does to one whose comp ends", async () => {
			given({ complimentary_since: 1 });
			expect(await service.openCheckout(7)).toEqual({ Status: "refused", Reason: "complimentary" });
			given({ complimentary_since: 1, complimentary_until: Date.now() + DAY });
			expect(await service.openCheckout(7)).toMatchObject({ Status: "open" });
		});

		it("reports an outage, and lets a bug through", async () => {
			vi.mocked(paddle.findOrCreateCustomer).mockRejectedValueOnce(outage());
			expect(await service.openCheckout(7)).toEqual({ Status: "refused", Reason: "provider_unavailable" });
			vi.mocked(paddle.findOrCreateCustomer).mockRejectedValueOnce(new Error("bug"));
			await expect(service.openCheckout(7)).rejects.toThrow("bug");
		});

		it("sells nothing on an instance without a checkout", async () => {
			vi.stubEnv("PADDLE_PRICE_ID", "");
			expect(await service.openCheckout(7)).toEqual({ Status: "refused", Reason: "not_configured" });
			expect(users.getUserById).not.toHaveBeenCalled();
		});
	});

	describe("openPortal", () => {
		it("opens the portal of the customer the account claimed", async () => {
			given({ billing_checkout_customer_id: "ctm_1", billing_customer_id: "ctm_1" });
			vi.mocked(paddle.createPortalSession).mockResolvedValue("https://portal.example/x");
			expect(await service.openPortal(7)).toEqual({ Status: "open", Url: "https://portal.example/x" });
		});

		it("never opens the portal of a customer only the payment named", async () => {
			given({ billing_customer_id: "ctm_somebody_else", subscription_status: "active" });
			expect(await service.openPortal(7)).toEqual({ Status: "refused", Reason: "no_customer" });
			expect(paddle.createPortalSession).not.toHaveBeenCalled();
		});

		it("reports an outage and a missing key", async () => {
			given({ billing_checkout_customer_id: "ctm_1" });
			vi.mocked(paddle.createPortalSession).mockRejectedValue(outage());
			expect(await service.openPortal(7)).toEqual({ Status: "refused", Reason: "provider_unavailable" });
			vi.stubEnv("PADDLE_API_KEY", "");
			expect(await service.openPortal(7)).toEqual({ Status: "refused", Reason: "not_configured" });
		});
	});

	describe("clearForDeletion", () => {
		const tracked = { billing_customer_id: "ctm_1", billing_subscription_id: "sub_1", billing_checkout_customer_id: "ctm_1" };

		it("clears an account that never bought anything without asking Paddle", async () => {
			expect(await service.clearForDeletion(7)).toMatchObject({ Status: "clear" });
			expect(paddle.listOpenSubscriptions).not.toHaveBeenCalled();
			expect(paddle.getSubscription).not.toHaveBeenCalled();
		});

		// Gap 3.1 of the #132 review: paid, and no webhook yet.
		it("sees a subscription whose first webhook has not arrived", async () => {
			given({ billing_checkout_customer_id: "ctm_1", billing_checkout_transaction_id: "txn_1" });
			vi.mocked(paddle.getTransaction).mockResolvedValue(transaction({ Status: "completed", SubscriptionId: "sub_1" }));
			vi.mocked(paddle.listOpenSubscriptions).mockResolvedValue([subscription()]);
			expect(await service.clearForDeletion(7)).toEqual({ Status: "still_billing" });
		});

		// Gap 4.1: the tracked one is canceled, an older one still charges.
		it("sees a second live subscription behind the tracked one", async () => {
			given({ ...tracked, billing_subscription_id: "sub_2", subscription_status: "canceled" });
			vi.mocked(paddle.listOpenSubscriptions).mockResolvedValue([subscription({ id: "sub_1" })]);
			vi.mocked(paddle.getSubscription).mockResolvedValue(subscription({ id: "sub_2", status: "canceled" }));
			expect(await service.clearForDeletion(7)).toEqual({ Status: "still_billing" });
		});

		it("finds a subscription that was paid for as another customer", async () => {
			given({ billing_checkout_customer_id: "ctm_1", billing_checkout_transaction_id: "txn_1" });
			vi.mocked(paddle.getTransaction).mockResolvedValue(transaction({ Status: "completed", CustomerId: "ctm_2", SubscriptionId: "sub_9" }));
			vi.mocked(paddle.getSubscription).mockResolvedValue(subscription({ id: "sub_9", customer_id: "ctm_2" }));
			expect(await service.clearForDeletion(7)).toEqual({ Status: "still_billing" });
			expect(paddle.listOpenSubscriptions).toHaveBeenCalledWith(["ctm_1", "ctm_2"]);
		});

		it.each([
			["set to cancel", subscription({ scheduled_change: cancelScheduled })],
			["paused with no resume", subscription({ status: "paused" })],
		])("clears a subscription that is %s", async (_, found) => {
			given({ ...tracked, subscription_status: "active" });
			vi.mocked(paddle.listOpenSubscriptions).mockResolvedValue([found]);
			expect(await service.clearForDeletion(7)).toMatchObject({ Status: "clear" });
		});

		it.each([
			["paused and set to resume", subscription({ status: "paused", scheduled_change: { action: "resume", effective_at: "2027-01-01T00:00:00Z", resume_at: null } })],
			["in a status the app doesn't know", subscription({ status: "brand_new" })],
		])("refuses for a subscription that is %s", async (_, found) => {
			given(tracked);
			vi.mocked(paddle.listOpenSubscriptions).mockResolvedValue([found]);
			expect(await service.clearForDeletion(7)).toEqual({ Status: "still_billing" });
		});

		it("believes Paddle over a stored state the webhook has not caught up with", async () => {
			given({ ...tracked, subscription_status: "active" });
			vi.mocked(paddle.getSubscription).mockResolvedValue(subscription({ status: "canceled" }));
			expect(await service.clearForDeletion(7)).toMatchObject({ Status: "clear" });
		});

		it("believes the stored state when Paddle has never heard of the subscription", async () => {
			given({ ...tracked, subscription_status: "active" });
			expect(await service.clearForDeletion(7)).toEqual({ Status: "still_billing" });
		});

		it("cancels a checkout that could still be paid", async () => {
			given({ billing_checkout_customer_id: "ctm_1", billing_checkout_transaction_id: "txn_1" });
			vi.mocked(paddle.getTransaction).mockResolvedValue(transaction());
			expect(await service.clearForDeletion(7)).toMatchObject({ Status: "clear" });
			expect(paddle.cancelTransaction).toHaveBeenCalledWith("txn_1");
		});

		it("holds the deletion when that checkout is paid first, or being processed", async () => {
			given({ billing_checkout_customer_id: "ctm_1", billing_checkout_transaction_id: "txn_1" });
			vi.mocked(paddle.getTransaction).mockResolvedValue(transaction());
			vi.mocked(paddle.cancelTransaction).mockRejectedValue(new PaddleApiError("cancel transaction", 400, "transaction_immutable"));
			expect(await service.clearForDeletion(7)).toEqual({ Status: "unconfirmed" });
			vi.mocked(paddle.getTransaction).mockResolvedValue(transaction({ Status: "paid" }));
			expect(await service.clearForDeletion(7)).toEqual({ Status: "unconfirmed" });
		});

		it("holds the deletion when Paddle can't be reached", async () => {
			given(tracked);
			vi.mocked(paddle.listOpenSubscriptions).mockRejectedValue(outage());
			expect(await service.clearForDeletion(7)).toEqual({ Status: "unconfirmed" });
		});

		it("goes by the stored state without an API key, and by nothing with billing off", async () => {
			vi.stubEnv("PADDLE_API_KEY", "");
			given({ ...tracked, subscription_status: "active" });
			expect(await service.clearForDeletion(7)).toEqual({ Status: "still_billing" });
			given({ ...tracked, subscription_status: "canceled" });
			expect(await service.clearForDeletion(7)).toMatchObject({ Status: "clear" });
			vi.stubEnv("PADDLE_WEBHOOK_SECRET", "");
			given({ ...tracked, subscription_status: "active" });
			expect(await service.clearForDeletion(7)).toEqual({ Status: "clear", Snapshot: null });
			expect(paddle.listOpenSubscriptions).not.toHaveBeenCalled();
		});

		it("holds the deletion of an account with a checkout when the API key is gone", async () => {
			vi.stubEnv("PADDLE_API_KEY", "");
			given({ billing_checkout_customer_id: "ctm_1", billing_checkout_transaction_id: "txn_1" });
			expect(await service.clearForDeletion(7)).toEqual({ Status: "unconfirmed" });
			expect(paddle.cancelTransaction).not.toHaveBeenCalled();
		});
	});
});
