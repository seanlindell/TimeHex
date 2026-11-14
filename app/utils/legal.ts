/**
 * The facts the public legal pages (/terms, /privacy, /refund, /contact) state
 * about who runs the hosted service at timehex.net. Every page reads them from
 * here, so each one is written in exactly one place (#124).
 *
 * TODO(#124) — fill in before applying to Paddle. Each value in square brackets
 * is a placeholder that renders on the pages as written:
 * - `operator` must match, character for character, the legal entity
 *   registered on the Paddle account. A mismatch is a documented rejection.
 * - `supportEmail` must be an address on the timehex.net domain.
 * - `hostingProvider` is the company whose servers run the database and app;
 *   it is listed as a subprocessor in the privacy policy.
 * - `backupRetention` is how long a deleted account can survive in backups,
 *   e.g. "30 days".
 * Bump `lastUpdated` whenever the wording of a policy changes.
 */
export const legalDetails = {
	/** The legal entity that operates the hosted service. PLACEHOLDER. */
	operator: "[LEGAL ENTITY NAME]",
	/** The support address on the timehex.net domain. PLACEHOLDER. */
	supportEmail: "[SUPPORT EMAIL]@timehex.net",
	/** The hosting provider, listed as a subprocessor. PLACEHOLDER. */
	hostingProvider: "[HOSTING PROVIDER]",
	/** How long backups keep data after it is deleted. PLACEHOLDER. */
	backupRetention: "[BACKUP RETENTION PERIOD]",
	/** The domain of the hosted service these pages describe. */
	domain: "timehex.net",
	/** When the policies last changed, shown on every legal page. */
	lastUpdated: "November 14, 2026",
} as const;

/** The public legal pages, in the order the legal navigation lists them. */
export const legalPages = [
	{ to: "/terms", label: "Terms of Service" },
	{ to: "/privacy", label: "Privacy Policy" },
	{ to: "/refund", label: "Refund Policy" },
	{ to: "/contact", label: "Contact" },
] as const;
