/**
 * The facts the public legal pages (/terms, /privacy, /refund, /contact) state
 * about who runs the hosted service at timehex.net. Every page reads them from
 * here, so each one is written in exactly one place (#124).
 *
 * - `operator` must match, character for character, the legal entity
 *   registered on the Paddle account. A mismatch is a documented rejection.
 * - `hostingProvider` is the company whose servers run the database and app;
 *   it is listed as a subprocessor in the privacy policy.
 * - `backupRetention` is how long a deleted account can survive in backups.
 *   Change it whenever the production backup schedule changes.
 * Bump `lastUpdated` whenever the wording of a policy changes.
 */
export const legalDetails = {
	/** The legal entity that operates the hosted service. */
	operator: "Lindell Solutions LLC",
	/** The address that answers support, privacy and refund requests. */
	supportEmail: "timehex@lindellsolutionsllc.com",
	/** The hosting provider, listed as a subprocessor. */
	hostingProvider: "Hetzner (Nuremberg)",
	/** How long backups keep data after it is deleted. */
	backupRetention: "3 days",
	/** The domain of the hosted service these pages describe. */
	domain: "timehex.net",
	/** When the policies last changed, shown on every legal page. */
	lastUpdated: "December 28, 2026",
} as const;

/** The public legal pages, in the order the legal navigation lists them. */
export const legalPages = [
	{ to: "/terms", label: "Terms of Service" },
	{ to: "/privacy", label: "Privacy Policy" },
	{ to: "/refund", label: "Refund Policy" },
	{ to: "/contact", label: "Contact" },
] as const;
