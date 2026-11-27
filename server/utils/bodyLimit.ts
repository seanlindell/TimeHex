/**
 * The largest request body the server reads, by path (hackathon security
 * review S3). h3 buffers a whole body in memory before parsing it and sets no
 * limit of its own, and the sign-in routes read theirs before any rate limit
 * or authorization, so without a cap a few concurrent multi-gigabyte posts
 * could exhaust the process. `server/middleware/00.bodyLimit.ts` enforces it
 * on every route, before any handler parses anything.
 *
 * The first matching prefix wins; anything else gets `DEFAULT_MAX_BODY_BYTES`.
 * A route that genuinely takes more (a file import) gets its own entry here
 * rather than a higher default.
 */

/** 1 MiB: far above any form or JSON body the app or its API sends today. */
export const DEFAULT_MAX_BODY_BYTES = 1024 * 1024;

/** 64 KiB for the unauthenticated sign-in and email routes, which carry a few fields. */
export const UNAUTHENTICATED_MAX_BODY_BYTES = 64 * 1024;

/**
 * The largest body the server still reads to its end, discarding it, before
 * answering 413. Answering first and closing the connection resets it under
 * a client still uploading, which often loses the 413 (a browser reports a
 * network error instead of "too large"), so a refused body up to this size
 * (declared, or chunked and counted as it arrives) is read and dropped
 * first, holding none of it. Past this the connection is closed unread.
 */
export const DISCARD_REFUSED_BODY_UP_TO_BYTES = 8 * 1024 * 1024;

/**
 * How long that read may take before the 413 goes out anyway and the
 * connection is closed: a stalled upload must not hold a request the server
 * has already refused. Ten seconds is 8 MiB at about 6.5 Mbit/s.
 */
export const DISCARD_REFUSED_BODY_DEADLINE_MS = 10_000;

/**
 * 32 MiB for the Toggl import: a 16 MiB CSV sent as a JSON string, whose
 * escaped quotes and newlines can nearly double it.
 */
export const IMPORT_MAX_BODY_BYTES = 32 * 1024 * 1024;

export const REQUEST_BODY_LIMITS: ReadonlyArray<{ prefix: string; maxBytes: number }> = [
  { prefix: "/api/user/import/", maxBytes: IMPORT_MAX_BODY_BYTES },
  { prefix: "/api/auth/", maxBytes: UNAUTHENTICATED_MAX_BODY_BYTES },
  { prefix: "/api/email/", maxBytes: UNAUTHENTICATED_MAX_BODY_BYTES },
];

/** The body cap for a request path (a query string is ignored). */
export function maxRequestBodyBytes(path: string): number {
  const queryStart = path.indexOf("?");
  const pathname = queryStart === -1 ? path : path.slice(0, queryStart);
  return REQUEST_BODY_LIMITS.find((limit) => pathname.startsWith(limit.prefix))?.maxBytes ?? DEFAULT_MAX_BODY_BYTES;
}
