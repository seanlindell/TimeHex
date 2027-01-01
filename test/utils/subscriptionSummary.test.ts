import { describe, expect, it } from "vitest";
import { subscriptionSummary } from "~/utils/subscriptionSummary";
import type { SubscriptionView } from "~~/shared/types/view/SubscriptionView";

const NOW = 1000;
const view = (overrides: Partial<SubscriptionView>): SubscriptionView => ({
	Status: null, PaidThrough: null, CancelsAt: null, ResumesAt: null, Complimentary: false, ComplimentaryUntil: null, Entitled: false, ...overrides,
});

describe("subscriptionSummary", () => {
	it.each([
		[{}, "Not subscribed", "no subscription", false],
		[{ Status: "active", PaidThrough: 2000 }, "Active", "Paid through day 2000, then renews", false],
		[{ Status: "active", PaidThrough: 2000, CancelsAt: 2000 }, "Active, cancelled", "Ends on day 2000", false],
		[{ Status: "trialing" }, "Trial", "Renews automatically", false],
		[{ Status: "past_due", PaidThrough: 900 }, "Payment overdue", "Paid through day 900", true],
		[{ Status: "paused" }, "Paused", "won't be charged", false],
		[{ Status: "paused", ResumesAt: 3000 }, "Paused", "charges again, on day 3000", false],
		[{ Status: "canceled", PaidThrough: 2000 }, "Cancelled", "Paid through day 2000", false],
		[{ Status: "canceled", PaidThrough: 900 }, "Lapsed", "was paid through day 900", false],
	] as const)("%j reads as %s", (overrides, label, detail, warning) => {
		const summary = subscriptionSummary(view(overrides), NOW, (instant) => `day ${instant}`);
		expect(summary).toMatchObject({ Label: label, Warning: warning });
		expect(summary.Detail).toContain(detail);
	});
});
