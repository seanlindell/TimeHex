import type { H3Event } from "h3";
import type { User } from "#auth-utils";
import type { DataExportFile } from "~/utils/server/services/interfaces/IDataExportService";

// A build holds a snapshot and then materializes the full account in
// memory. JSON and CSV share the same process budget.
const accountsExporting = new Set<number>();
const MAX_EXPORT_BUILDS = 2;

/**
 * The shared tail of the two export routes: spend one point of the account's
 * export limit, build the file, and send it as a download. Deliberately no
 * billing check — an account whose subscription has lapsed keeps its export
 * (#134).
 */
export async function sendDataExport(
	event: H3Event,
	user: User,
	build: (userId: number) => Promise<DataExportFile>,
): Promise<string | Uint8Array> {
	// Check before charging the hourly budget so a busy response is retryable.
	if (accountsExporting.has(user.id) || accountsExporting.size >= MAX_EXPORT_BUILDS) {
		setResponseHeader(event, "Retry-After", 30);
		throw createError({ statusCode: 503, statusMessage: "Export busy. Try again shortly." });
	}

	accountsExporting.add(user.id);
	try {
		const rateLimitService = resolve(event, "rateLimitService");
		const limit = await rateLimitService.consume("dataExport", String(user.id), getClientIp(event));
		if (!limit.Allowed) {
			setResponseHeader(event, "Retry-After", limit.RetryAfterSeconds);
			throw createError({
				statusCode: 429,
				statusMessage: "Too many exports; try again later",
				data: { code: "rate_limited", retryAfterSeconds: limit.RetryAfterSeconds },
			});
		}

		const file = await build(user.id);

		setResponseHeaders(event, {
			"Content-Type": file.ContentType,
			"Content-Disposition": `attachment; filename="${file.FileName}"`,
			// A full copy of the account's data: never keep it in a shared cache.
			"Cache-Control": "no-store",
		});

		return file.Body;
	} finally {
		// Disconnecting does not stop a snapshot or compression in progress.
		accountsExporting.delete(user.id);
	}
}
