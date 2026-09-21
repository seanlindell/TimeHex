/**
 * Every word on the public landing page (`/`) and the pricing page
 * (`/pricing`) lives here, so the copy can be written and reviewed in one
 * place without touching the templates.
 *
 * Strings that still hold `LOREM` are placeholders. Each one carries a
 * `// TODO copy:` comment saying what it should say. The numbers and the
 * links are real and come from the launch plan (#123, #124, #129).
 *
 * Positioning, from #123: lead with time budgeting and goals, not "a Toggl
 * alternative". Toggl and Clockify own billable-hours tracking; TimeHex is for
 * people tracking all of their time against targets. Mention self-hosting and
 * full data ownership: the hosted plan is cheaper than the cheapest VPS.
 */

const LOREM =
	"Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.";

/** The hosted plan. `pricing.vue` renders these; the copy below quotes them. */
export const hostedPlan = {
	priceUsd: 25,
	period: "year",
	/** From #124: an unconditional 30-day money-back guarantee, no qualifiers. */
	refundDays: 30,
} as const;

/** Where the footer sends people. The four legal pages are #124's work. */
export const marketingLinks = {
	terms: "/terms",
	privacy: "/privacy",
	refund: "/refund",
	contact: "/contact",
	github: "https://github.com/seanlindell/TimeHex",
	// TODO copy: the support address on the timehex.net domain (#124).
	supportEmail: "support@timehex.net",
} as const;

export interface Screenshot {
	/** Path under `public/`, e.g. `/marketing/web-dashboard.png`. `null` shows a placeholder box. */
	src: string | null;
	/** Read by screen readers and shown when the image is missing. */
	alt: string;
	caption: string;
}

export interface Feature {
	/** An icon from the locally bundled Heroicons set. */
	icon: string;
	title: string;
	description: string;
}

export interface Faq {
	question: string;
	answer: string;
}

export const landingCopy = {
	hero: {
		// TODO copy: the one-line promise. "Take back your time." is the current tagline; keep or replace.
		tagline: "Take back your time.",
		// TODO copy: two sentences. What TimeHex is (time budgeting against goals) and who it is for.
		lead: LOREM,
		primaryCta: "Start tracking",
		secondaryCta: "See pricing",
	},

	explanation: {
		// TODO copy: section heading, e.g. "Budget your time like money".
		heading: "Lorem ipsum",
		// TODO copy: two or three short paragraphs. The problem, how goals + buckets solve it, why not a billable-hours tracker.
		paragraphs: [LOREM, LOREM],
	},

	screenshots: {
		// TODO copy: section heading.
		heading: "Lorem ipsum",
		// TODO assets: drop the images into `public/marketing/` and set `src`. Sizes: web 1600x1000, iOS 1290x2796 (6.7").
		items: [
			{ src: null, alt: "The TimeHex web dashboard", caption: "Web app: dashboard" },
			{ src: null, alt: "The TimeHex month report", caption: "Web app: month report" },
			{ src: null, alt: "The TimeHex iOS app tracking a flow", caption: "iOS app: tracking" },
		] as Screenshot[],
	},

	features: {
		// TODO copy: section heading, e.g. "What you get".
		heading: "Lorem ipsum",
		// The goals system leads (#123). Rewrite each description; keep the order.
		items: [
			{
				icon: "heroicons:chart-bar-solid",
				title: "Goals",
				// TODO copy: goals are the differentiator. Targets per bucket, per day type, weighted, with completion percentages.
				description: LOREM,
			},
			{
				icon: "heroicons:archive-box-solid",
				title: "Buckets and tags",
				// TODO copy: categorise every minute; tags cut across buckets.
				description: LOREM,
			},
			{
				icon: "heroicons:play-circle-solid",
				title: "One-tap tracking",
				// TODO copy: the current flow, switching, splitting, manual entries.
				description: LOREM,
			},
			{
				icon: "heroicons:calendar-days-solid",
				title: "Reports",
				// TODO copy: day summary, month calendar, hourly heatmap, entry query.
				description: LOREM,
			},
			{
				icon: "heroicons:device-phone-mobile-solid",
				title: "iOS app",
				// TODO copy: native app, Live Activity, widgets, App Intents.
				description: LOREM,
			},
			{
				icon: "heroicons:code-bracket-solid",
				title: "Open API",
				// TODO copy: API keys, documented public API, build your own integrations.
				description: LOREM,
			},
		] as Feature[],
	},

	selfHosting: {
		// TODO copy: section heading, e.g. "Your data, your server".
		heading: "Lorem ipsum",
		// TODO copy: one paragraph. Open source, Docker Compose, full data ownership, export any time.
		body: LOREM,
		cta: "Read the self-hosting guide",
	},

	pricingTeaser: {
		// TODO copy: section heading, e.g. "Simple pricing".
		heading: "Lorem ipsum",
		// TODO copy: one sentence. The hosted plan costs less than the cheapest VPS; self-hosting is free.
		body: LOREM,
		cta: "See pricing",
	},

	closing: {
		// TODO copy: final call to action heading.
		heading: "Lorem ipsum",
		cta: "Create your account",
	},
} as const;

export const pricingCopy = {
	// TODO copy: page heading and one-line intro.
	heading: "Pricing",
	intro: LOREM,

	hosted: {
		name: "Hosted",
		// TODO copy: one line, e.g. "We run it, you track."
		summary: LOREM,
		// TODO copy: what the hosted plan includes. Keep each item short.
		includes: [LOREM, LOREM, LOREM, LOREM],
		cta: "Sign up",
		// Renders the refund guarantee under the price; the number comes from `hostedPlan`.
		guaranteeLabel: "money-back guarantee, no questions asked",
	},

	selfHosted: {
		name: "Self-hosted",
		priceLabel: "Free",
		// TODO copy: one line, e.g. "Run it on your own server."
		summary: LOREM,
		// TODO copy: what self-hosting gives and asks for. Docker Compose, PostgreSQL, your own backups.
		includes: [LOREM, LOREM, LOREM, LOREM],
		cta: "View on GitHub",
	},

	// TODO copy: three to five questions. Suggested: what happens when I stop paying (read-only, export stays), can I move between hosted and self-hosted, is there a free trial, how do refunds work.
	faq: [
		{ question: "Lorem ipsum dolor sit amet?", answer: LOREM },
		{ question: "Lorem ipsum dolor sit amet?", answer: LOREM },
		{ question: "Lorem ipsum dolor sit amet?", answer: LOREM },
	] as Faq[],
} as const;
