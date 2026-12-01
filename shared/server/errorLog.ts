import { randomUUID } from "node:crypto";
import type { H3Event } from "h3";

type RequestContext = Pick<H3Event, "context">;

declare module "h3" {
	interface H3EventContext {
		timehexRequestId?: string;
	}
}

/** Logs only metadata. The caller supplies a fixed diagnostic message because
 * even Error.message can embed SQL parameters, row values or a request URL. */
export function logServerError(message: string, error: unknown, event?: RequestContext): void {
	let code: string | number | null = null;
	const seen = new Set<Error>();
	let source = error;
	// H3 normally wraps an unhandled exception in an H3Error. Use the
	// original class, and look further down for a driver code (e.g. SQLSTATE).
	while (source instanceof Error && source.constructor.name === "H3Error" && source.cause instanceof Error && !seen.has(source)) {
		seen.add(source);
		source = source.cause;
	}

	const name = source instanceof Error ? source.constructor.name : "Error";
	let cause = source;
	while (cause instanceof Error && !seen.has(cause)) {
		seen.add(cause);
		const { code: candidate, statusCode } = cause as Error & { code?: unknown; statusCode?: unknown };
		if (typeof candidate === "string" && /^(?:[0-9A-Z]{5}|E[A-Z][A-Z0-9_]{2,31})$/.test(candidate)) {
			code = candidate;
			break;
		}
		if (typeof statusCode === "number" && Number.isInteger(statusCode) && statusCode >= 100 && statusCode <= 599) {
			code ??= statusCode;
		}
		cause = cause.cause;
	}
	// Generate IDs locally so callers cannot inject a token into the log
	// through an incoming X-Request-ID header. Background work has no request.
	const requestId = event ? (event.context.timehexRequestId ??= randomUUID()) : null;
	console.error({ name, message, code, requestId });
}
