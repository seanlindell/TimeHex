import type { ConsoleMessage, Page } from "@playwright/test";

/**
 * Everything Vue says about a hydration mismatch: the summary line
 * ("Hydration completed but contains mismatches.") and, where it reports
 * them, the details ("[Vue warn]: Hydration style mismatch on …", "…text
 * content mismatch…", "…node mismatch…" and so on).
 */
export const HYDRATION_MISMATCH = /Hydration\b.*\bmismatch/i;

/**
 * Starts recording the hydration mismatches Vue reports on `page`, and returns
 * a function that stops recording and hands back what it heard, each line
 * prefixed with the address the page was on.
 *
 * Start it before `goto`: Vue reports a mismatch while it hydrates, which is
 * before the page has finished loading.
 *
 * What Vue reports depends on the build (#246):
 *
 * - Under `nuxt dev` every mismatch is reported, with the element and both
 *   values, followed by the summary line.
 * - A production build does not compare attributes at all, so a `style` or
 *   `class` that differs between the server and the browser is neither
 *   reported nor corrected: the page keeps the server's value. Only a
 *   mismatched text or node is reported there, and only as the summary line.
 *
 * So a guard against attribute mismatches belongs in the dev-server check
 * (`pnpm test:dev`), which is where the one for #246 lives; under the
 * browser suite this records the text and node mismatches only.
 */
export function recordHydrationMismatches(page: Page): () => string[] {
	const reports: string[] = [];
	const listener = (message: ConsoleMessage) => {
		const text = message.text();
		if (HYDRATION_MISMATCH.test(text)) {
			reports.push(`${page.url()}: ${text}`);
		}
	};

	page.on("console", listener);
	return () => {
		page.off("console", listener);
		return reports;
	};
}
