/**
 * What this instance's billing can do, for signed-in and signed-out pages
 * alike. Everything here is public: the client token is made to be shipped to
 * browsers, and can only open checkouts.
 */
export type BillingConfigView = {
    /** Billing is on. When it is not, there is no plan to buy and nothing to show. */
    Enabled: boolean;
    /** Subscriptions can be bought here. Pages must not say so otherwise. */
    CheckoutOpen: boolean;
    /** Paddle's customer portal can be opened from account settings. */
    PortalOpen: boolean;
    /** The Paddle.js token, or null while checkout is closed. */
    ClientToken: string | null;
    /** Whether the token belongs to Paddle's sandbox, where no money moves. */
    Sandbox: boolean;
};
