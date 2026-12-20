/**
 * The Paddle settings, read from the environment in one place.
 * `server/utils/integrations.ts` (the endpoints) and the billing services,
 * which run outside Nitro too, both ask here.
 */
export type PaddleConfig = {
    /** `pdl_ntfset_…`: verifies webhooks. Nothing about billing is on without it. */
    webhookSecret: string;
    /** `pdl_live_apikey_…` or `pdl_sdbx_apikey_…`: server-to-server calls. */
    apiKey: string;
    /** `live_…` or `test_…`: Paddle.js in the browser. Made to be public. */
    clientToken: string;
    /** `pri_…`: the hosted plan's recurring price. */
    priceId: string;
    /** Whether the API key belongs to a sandbox account; Paddle puts it in the key. */
    sandbox: boolean;
};

function read(name: string): string {
    return (process.env[name] ?? "").trim();
}

export function paddleConfig(): PaddleConfig {
    const apiKey = read("PADDLE_API_KEY");
    return {
        webhookSecret: read("PADDLE_WEBHOOK_SECRET"),
        apiKey,
        clientToken: read("PADDLE_CLIENT_TOKEN"),
        priceId: read("PADDLE_PRICE_ID"),
        sandbox: apiKey.startsWith("pdl_sdbx_"),
    };
}

/** Billing is on: webhooks are accepted and subscription state counts. */
export function isPaddleConfigured(): boolean {
    return paddleConfig().webhookSecret.length > 0;
}

/** Billing is on and Paddle's API can be asked: the portal, and the check at account deletion. */
export function isPaddleApiConfigured(): boolean {
    return isPaddleConfigured() && paddleConfig().apiKey.length > 0;
}

let warnedMixedEnvironments = false;

/**
 * Everything a checkout needs is set, so subscriptions are open. A half
 * configured instance counts as closed, and so does one that mixes a sandbox
 * key with a live token, whose checkouts could only fail.
 */
export function isPaddleCheckoutConfigured(): boolean {
    const { clientToken, priceId, sandbox } = paddleConfig();
    if (!isPaddleApiConfigured() || clientToken.length === 0 || priceId.length === 0) return false;

    if (clientToken.startsWith("test_") !== sandbox) {
        if (!warnedMixedEnvironments) {
            warnedMixedEnvironments = true;
            console.warn("billing: PADDLE_API_KEY and PADDLE_CLIENT_TOKEN belong to different Paddle environments; checkout stays closed");
        }
        return false;
    }
    return true;
}
