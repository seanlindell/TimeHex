import type { IncomingMessage } from "node:http";
import type { H3Event } from "h3";
import { maxRequestBodyBytes } from "../utils/bodyLimit";

// Runs before every other middleware and every route (Nitro orders middleware
// by file name), so no handler ever buffers more than the cap in
// `server/utils/bodyLimit.ts`. Answers 413 with `data.code` "body_too_large".

const PAYLOAD_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

// h3 (1.x) keeps the promise of a request's raw body under this registry
// symbol and reuses it when a handler reads the body, so a chunked body read
// here under the cap is read only once.
const RAW_BODY = Symbol.for("h3RawBody");

type RequestWithRawBody = IncomingMessage & { [RAW_BODY]?: Promise<Buffer> };

function tooLarge(event: H3Event, limit: number): never {
	// Do not keep the connection for the rest of an oversized upload.
	setResponseHeader(event, "Connection", "close");
	throw createError({
		statusCode: 413,
		statusMessage: "Request body too large",
		data: { code: "body_too_large", maxBytes: limit },
	});
}

/** Where a capped read starts; it grows by doubling, never past the cap. */
const INITIAL_BODY_BUFFER_BYTES = 16 * 1024;

/**
 * The body, or null once it passes `limit` (the rest is then left unread).
 * Each fragment is copied into one buffer as it arrives rather than kept:
 * a fragment is a slice that pins the socket read it came from, so keeping
 * thousands of tiny ones (a deliberately fragmented upload) would hold far
 * more memory than the cap. This way the memory held is at most `limit`.
 */
function readCapped(req: IncomingMessage, limit: number): Promise<Buffer | null> {
	return new Promise((resolve, reject) => {
		let body = Buffer.allocUnsafe(Math.min(INITIAL_BODY_BUFFER_BYTES, limit));
		let size = 0;
		const cleanup = () => {
			req.off("data", onData);
			req.off("end", onEnd);
			req.off("error", onError);
		};
		function onData(chunk: Buffer) {
			if (size + chunk.length > limit) {
				cleanup();
				resolve(null);
				return;
			}
			if (size + chunk.length > body.length) {
				const grown = Buffer.allocUnsafe(Math.min(limit, Math.max(body.length * 2, size + chunk.length)));
				body.copy(grown, 0, 0, size);
				body = grown;
			}
			chunk.copy(body, size);
			size += chunk.length;
		}
		function onEnd() {
			cleanup();
			resolve(body.subarray(0, size));
		}
		function onError(error: Error) {
			cleanup();
			reject(error);
		}
		req.on("data", onData).on("end", onEnd).on("error", onError);
	});
}

export default defineEventHandler(async (event) => {
	if (!PAYLOAD_METHODS.has(event.method.toUpperCase())) return;

	const req = event.node.req as RequestWithRawBody;
	const limit = maxRequestBodyBytes(event.path);

	// A declared length is checked without reading anything; Node's parser
	// never delivers more than it, so nothing further is needed.
	const declared = req.headers["content-length"];
	if (declared !== undefined) {
		const length = Number(declared);
		if (!Number.isFinite(length) || length > limit) tooLarge(event, limit);
		return;
	}

	// A chunked body declares nothing, so it has to be counted as it arrives.
	// Not here, though: reading it now would make every chunked request wait
	// for, and hold, its upload before routing and authorization, which reject
	// most bad requests without reading any body at all. Instead h3 is handed
	// a body that is read, under the cap, the first time a handler asks for it.
	if (!/\bchunked\b/i.test(String(req.headers["transfer-encoding"] ?? ""))) return;
	if (req[RAW_BODY] !== undefined) return;

	let pending: Promise<Buffer> | undefined;
	Object.defineProperty(req, RAW_BODY, {
		configurable: true,
		enumerable: false,
		get() {
			pending ??= readCapped(req, limit).then((body) => body ?? tooLarge(event, limit));
			return pending;
		},
		set(value: Promise<Buffer>) {
			Object.defineProperty(req, RAW_BODY, { value, writable: true, configurable: true, enumerable: false });
		},
	});
});
