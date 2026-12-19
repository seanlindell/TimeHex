import type { H3Event } from "h3";
import type { User } from "#auth-utils";
import type { DataExportFile } from "~/utils/server/services/interfaces/IDataExportService";

// A build holds a snapshot and then materializes the full account in
// memory. JSON and CSV share the same process budget.
let activeBuilds = 0;
// Allow both formats together without one account taking every slot.
const buildsByAccount = new Map<number, number>();
const MAX_ACCOUNT_BUILDS = 2;
export const MAX_EXPORT_BUILDS = 3;
export const EXPORT_RETRY_SECONDS = 30;

function checkExportCapacity(event: H3Event, userId: number) {
	if (activeBuilds >= MAX_EXPORT_BUILDS || (buildsByAccount.get(userId) ?? 0) >= MAX_ACCOUNT_BUILDS) {
		setResponseHeader(event, "Retry-After", EXPORT_RETRY_SECONDS);
		throw createError({
			statusCode: 503,
			statusMessage: "Export busy. Try again shortly.",
			data: { code: "export_busy", retryAfterSeconds: EXPORT_RETRY_SECONDS },
		});
	}
}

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
	// Avoid charging a request when the process is already full.
	checkExportCapacity(event, user.id);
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

	// Other builds can start during the hourly check. Take a slot only
	// after it succeeds, with no await between checking and incrementing.
	checkExportCapacity(event, user.id);
	buildsByAccount.set(user.id, (buildsByAccount.get(user.id) ?? 0) + 1);
	activeBuilds++;
	try {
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
		activeBuilds--;
		const remaining = buildsByAccount.get(user.id)! - 1;
		if (remaining) buildsByAccount.set(user.id, remaining);
		else buildsByAccount.delete(user.id);
	}
}
