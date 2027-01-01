import { paddleConfig } from "../paddleConfig";
import { isRecord, nestedDateProblem, parsePaddleSubscription, type PaddleSubscription } from "../paddleSubscription";
import { PaddleApiError, type IPaddleApiService, type PaddleTransaction } from "./interfaces/IPaddleApiService";

const LIVE_URL = "https://api.paddle.com";
const SANDBOX_URL = "https://sandbox-api.paddle.com";

/** Someone is waiting on the other end of every call. */
const TIMEOUT_MS = 10_000;

/** 200 subscriptions a page; more pages than this for one account means something is wrong. */
const MAX_PAGES = 10;

type PaddleAnswer = { data: unknown; hasMore: boolean };

/** Paddle's REST API over `fetch`. The key comes from `PADDLE_API_KEY`, and says which environment to call. */
export class PaddleApiService implements IPaddleApiService {

    async listOpenSubscriptions(customerIds: string[]): Promise<PaddleSubscription[]> {
        if (customerIds.length === 0) return [];

        const operation = "list subscriptions";
        const found: PaddleSubscription[] = [];
        let after: string | null = null;
        for (let page = 0; page < MAX_PAGES; page++) {
            const query = new URLSearchParams({
                customer_id: customerIds.join(","),
                status: "active,trialing,past_due,paused",
                per_page: "200",
            });
            if (after !== null) query.set("after", after);

            const { data, hasMore } = await this.request(operation, "GET", `/subscriptions?${query}`);
            if (!Array.isArray(data)) throw new PaddleApiError(operation, null, "unreadable_answer");
            const subscriptions = data.map((item) => this.readSubscription(operation, item));
            found.push(...subscriptions);

            const last = subscriptions.at(-1);
            if (!hasMore || last === undefined) return found;
            after = last.id;
        }
        throw new PaddleApiError(operation, null, "too_many_pages");
    }

    async getSubscription(subscriptionId: string): Promise<PaddleSubscription | null> {
        const operation = "get subscription";
        const answer = await this.requestOrNull(operation, `/subscriptions/${encodeURIComponent(subscriptionId)}`);
        return answer === null ? null : this.readSubscription(operation, answer.data);
    }

    async getTransaction(transactionId: string): Promise<PaddleTransaction | null> {
        const operation = "get transaction";
        const answer = await this.requestOrNull(operation, `/transactions/${encodeURIComponent(transactionId)}`);
        return answer === null ? null : this.readTransaction(operation, answer.data);
    }

    async createTransaction({ CustomerId, PriceId, UserId }: { CustomerId: string; PriceId: string; UserId: number }): Promise<PaddleTransaction> {
        const operation = "create transaction";
        const { data } = await this.request(operation, "POST", "/transactions", {
            items: [{ price_id: PriceId, quantity: 1 }],
            customer_id: CustomerId,
            collection_mode: "automatic",
            custom_data: { user_id: UserId },
        });
        return this.readTransaction(operation, data);
    }

    async cancelTransaction(transactionId: string): Promise<void> {
        const operation = "cancel transaction";
        const { data } = await this.request(operation, "PATCH", `/transactions/${encodeURIComponent(transactionId)}`, { status: "canceled" });
        if (this.readTransaction(operation, data).Status !== "canceled") {
            throw new PaddleApiError(operation, null, "not_canceled");
        }
    }

    async findOrCreateCustomer(email: string): Promise<string> {
        const operation = "create customer";
        try {
            const { data } = await this.request(operation, "POST", "/customers", { email });
            return this.readId(operation, data, "ctm_");
        } catch (error) {
            if (!(error instanceof PaddleApiError) || error.paddleCode !== "customer_already_exists") throw error;
        }
        return await this.findCustomer(email);
    }

    /** The existing customer with this address, brought back when it was archived. */
    private async findCustomer(email: string): Promise<string> {
        const operation = "find customer";
        const query = new URLSearchParams({ email, status: "active,archived" });
        const { data } = await this.request(operation, "GET", `/customers?${query}`);
        // The filter takes a list, so an address is compared again rather
        // than trusting that the first row is the one asked for.
        const match = (Array.isArray(data) ? data : []).find((item) =>
            isRecord(item) && typeof item.email === "string" && item.email.toLowerCase() === email.toLowerCase());
        const id = this.readId(operation, match, "ctm_");
        if (isRecord(match) && match.status === "archived") {
            await this.request("reactivate customer", "PATCH", `/customers/${encodeURIComponent(id)}`, { status: "active" });
        }
        return id;
    }

    async createPortalSession(customerId: string): Promise<string> {
        const operation = "create portal session";
        const { data } = await this.request(operation, "POST", `/customers/${encodeURIComponent(customerId)}/portal-sessions`, {});
        const urls = isRecord(data) && isRecord(data.urls) ? data.urls : null;
        const overview = urls !== null && isRecord(urls.general) ? urls.general.overview : null;
        // The browser is sent there, so it has to be a web address.
        if (typeof overview !== "string" || !overview.startsWith("https://")) {
            throw new PaddleApiError(operation, null, "unreadable_answer");
        }
        return overview;
    }

    private async requestOrNull(operation: string, path: string): Promise<PaddleAnswer | null> {
        try {
            return await this.request(operation, "GET", path);
        } catch (error) {
            if (error instanceof PaddleApiError && error.statusCode === 404) return null;
            throw error;
        }
    }

    private async request(operation: string, method: "GET" | "POST" | "PATCH", path: string, body?: unknown): Promise<PaddleAnswer> {
        const { apiKey, sandbox } = paddleConfig();

        let status: number;
        let answer: unknown;
        try {
            const response = await fetch(`${sandbox ? SANDBOX_URL : LIVE_URL}${path}`, {
                method,
                headers: {
                    "Authorization": `Bearer ${apiKey}`,
                    "Paddle-Version": "1",
                    ...(body === undefined ? {} : { "Content-Type": "application/json" }),
                },
                body: body === undefined ? undefined : JSON.stringify(body),
                signal: AbortSignal.timeout(TIMEOUT_MS),
            });
            status = response.status;
            answer = await response.json().catch(() => null);
        } catch (error) {
            throw new PaddleApiError(operation, null, null, { cause: error });
        }

        if (status < 200 || status > 299) {
            const code = isRecord(answer) && isRecord(answer.error) ? answer.error.code : null;
            throw new PaddleApiError(operation, status, typeof code === "string" && /^[a-z0-9_]{1,80}$/.test(code) ? code : null);
        }
        if (!isRecord(answer)) throw new PaddleApiError(operation, status, "unreadable_answer");

        const pagination = isRecord(answer.meta) && isRecord(answer.meta.pagination) ? answer.meta.pagination : null;
        return { data: answer.data, hasMore: pagination?.has_more === true };
    }

    private readSubscription(operation: string, data: unknown): PaddleSubscription {
        const subscription = isRecord(data) && nestedDateProblem(data) === null ? parsePaddleSubscription(data) : null;
        if (subscription === null) throw new PaddleApiError(operation, null, "unreadable_answer");
        return subscription;
    }

    private readTransaction(operation: string, data: unknown): PaddleTransaction {
        if (!isRecord(data) || typeof data.status !== "string") throw new PaddleApiError(operation, null, "unreadable_answer");
        const items = Array.isArray(data.items) ? data.items : [];
        return {
            Id: this.readId(operation, data, "txn_"),
            Status: data.status,
            CustomerId: typeof data.customer_id === "string" ? data.customer_id : null,
            SubscriptionId: typeof data.subscription_id === "string" ? data.subscription_id : null,
            PriceIds: items.flatMap((item) =>
                isRecord(item) && isRecord(item.price) && typeof item.price.id === "string" ? [item.price.id] : []),
        };
    }

    private readId(operation: string, data: unknown, prefix: string): string {
        if (!isRecord(data) || typeof data.id !== "string" || !data.id.startsWith(prefix)) {
            throw new PaddleApiError(operation, null, "unreadable_answer");
        }
        return data.id;
    }
}
