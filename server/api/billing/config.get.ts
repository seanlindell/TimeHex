import type { BillingConfigView } from "~~/shared/types/view/BillingConfigView";

// Public, like /api/auth/providers: the pricing page has to know whether
// subscriptions can be bought here before anybody signs in, and the checkout
// page needs the Paddle.js token. The endpoints behind it stay authoritative.
export default defineEventHandler((event): BillingConfigView => resolve(event, "billingService").getConfig());
