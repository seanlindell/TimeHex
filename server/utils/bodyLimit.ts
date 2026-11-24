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
 * The largest declared body the server still reads to its end, discarding it,
 * after refusing it. The 413 is sent before the body is read; closing the
 * connection then resets it under a client still uploading, which often
 * loses the 413 (a browser reports a network error instead of "too large").
 * Kept open, Node reads and drops the rest before the connection's next
 * request, holding none of it. Past this, or for a chunked upload of unknown
 * size, the connection is closed rather than read for that long.
 */
export const DISCARD_REFUSED_BODY_UP_TO_BYTES = 8 * 1024 * 1024;

export const REQUEST_BODY_LIMITS: ReadonlyArray<{ prefix: string; maxBytes: number }> = [
  { prefix: "/api/auth/", maxBytes: UNAUTHENTICATED_MAX_BODY_BYTES },
  { prefix: "/api/email/", maxBytes: UNAUTHENTICATED_MAX_BODY_BYTES },
];

/** The body cap for a request path (a query string is ignored). */
export function maxRequestBodyBytes(path: string): number {
  const queryStart = path.indexOf("?");
  const pathname = queryStart === -1 ? path : path.slice(0, queryStart);
  return REQUEST_BODY_LIMITS.find((limit) => pathname.startsWith(limit.prefix))?.maxBytes ?? DEFAULT_MAX_BODY_BYTES;
}
