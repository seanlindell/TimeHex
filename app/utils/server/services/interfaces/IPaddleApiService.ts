import type { PaddleSubscription } from "../../paddleSubscription";

/** The fields the app reads out of Paddle's transaction entity. */
export type PaddleTransaction = {
    Id: string;
    /** `draft` and `ready` can still be paid; the rest have been, or never will be. */
    Status: string;
    CustomerId: string | null;
    /** Set once a paid transaction has created its subscription. */
    SubscriptionId: string | null;
    PriceIds: string[];
};

/**
 * A Paddle request that failed: no answer in time, an error status, or an
 * answer that could not be read. Never carries what was sent.
 */
export class PaddleApiError extends Error {
    constructor(
        operation: string,
        /** The HTTP status, or null when there was no answer. */
        readonly statusCode: number | null,
        /** Paddle's error code, such as `forbidden`, when it sent one. */
        readonly paddleCode: string | null,
        options?: ErrorOptions,
    ) {
        super(`Paddle: ${operation} failed (${paddleCode ?? statusCode ?? "no answer"})`, options);
        this.name = "PaddleApiError";
    }
}

/**
 * The few calls the app makes to Paddle's API, and nothing else: no business
 * rules here. Every method throws `PaddleApiError` when Paddle does not give
 * a usable answer; a "not found" is an answer, and reads as null.
 *
 * https://developer.paddle.com/api-reference/overview
 */
export interface IPaddleApiService {
    /** Every subscription of these customers that is not canceled, across all pages. */
    listOpenSubscriptions(customerIds: string[]): Promise<PaddleSubscription[]>;

    getSubscription(subscriptionId: string): Promise<PaddleSubscription | null>;

    getTransaction(transactionId: string): Promise<PaddleTransaction | null>;

    /**
     * Create the transaction a checkout collects payment for. `userId` goes
     * into `custom_data.user_id`, which Paddle copies to the subscription the
     * payment creates; the webhook finds the account by it.
     */
    createTransaction(input: { CustomerId: string; PriceId: string; UserId: number }): Promise<PaddleTransaction>;

    /** Cancel an unpaid transaction, so it can never be paid. Throws when Paddle refuses. */
    cancelTransaction(transactionId: string): Promise<void>;

    /**
     * The id of the customer with this email address. Paddle keeps one per
     * address, ignoring letter case, so it may have existed before.
     */
    findOrCreateCustomer(email: string): Promise<string>;

    /** A signed-in link to the customer's portal. Temporary: make one per visit, never store it. */
    createPortalSession(customerId: string): Promise<string>;
}
