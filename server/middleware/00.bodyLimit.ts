import type { IncomingMessage } from "node:http";
import type { H3Event } from "h3";
import { DISCARD_REFUSED_BODY_UP_TO_BYTES, maxRequestBodyBytes } from "../utils/bodyLimit";

// Runs before every other middleware and every route (Nitro orders middleware
// by file name), so no handler ever buffers more than the cap in
// `server/utils/bodyLimit.ts`. Answers 413 with `data.code` "body_too_large".

const PAYLOAD_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

// h3 (1.x) keeps the promise of a request's raw body under this registry
// symbol and reuses it when a handler reads the body, so a body read
// here under the cap is read only once.
const RAW_BODY = Symbol.for("h3RawBody");

type RequestWithRawBody = IncomingMessage & { [RAW_BODY]?: Promise<Buffer> };

function tooLarge(event: H3Event, limit: number, declaredLength?: number): never {
	// A declared body not much over the cap is left to Node to discard, so the
	// client reads the 413; anything else does not keep the connection.
	if (declaredLength === undefined || !(declaredLength <= DISCARD_REFUSED_BODY_UP_TO_BYTES)) {
		setResponseHeader(event, "Connection", "close");
	}
	throw createError({
		statusCode: 413,
		statusMessage: "Request body too large",
		data: { code: "body_too_large", maxBytes: limit },
	});
}

/** Where a read of unknown length starts; it grows by doubling, never past the cap. */
const INITIAL_BODY_BUFFER_BYTES = 16 * 1024;

/**
 * The body, or null once it passes `limit` (the rest is then left unread).
 * Each fragment is copied into one buffer as it arrives rather than kept:
 * a fragment is a slice that pins the socket read it came from, so keeping
 * thousands of tiny ones (a deliberately fragmented upload) would hold far
 * more memory than the cap. This way the memory held is at most `limit`.
 *
 * `expected` is a declared length, already checked against the cap: the
 * buffer is then exactly that size, so a small request holds no more than
 * it sent. Without one, nothing is allocated before the first fragment.
 */
function readCapped(req: IncomingMessage, limit: number, expected?: number): Promise<Buffer | null> {
	return new Promise((resolve, reject) => {
		let body = Buffer.alloc(0);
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
				const wanted = body.length === 0 ? (expected ?? INITIAL_BODY_BUFFER_BYTES) : body.length * 2;
				// Its own memory, not a slice of Node's shared pool for small
				// buffers, which a small body would otherwise keep alive whole.
				const grown = Buffer.allocUnsafeSlow(Math.min(limit, Math.max(wanted, size + chunk.length)));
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

	// A declared length over the cap is refused without reading anything.
	// One within it still goes through the capped reader below: Node never
	// delivers more than the declared bytes, but h3's own reader keeps every
	// fragment they arrive in, so a body sent a byte at a time would hold far
	// more memory than its length.
	const declared = req.headers["content-length"];
	let length: number | undefined;
	if (declared !== undefined) {
		length = Number(declared);
		if (!Number.isFinite(length) || length > limit) tooLarge(event, limit, Number.isFinite(length) ? length : undefined);
		// h3 reads an empty declared body as no body at all; leave that to it.
		if (length === 0) return;
	}
	// Otherwise only a chunked body has anything to read.
	else if (!/\bchunked\b/i.test(String(req.headers["transfer-encoding"] ?? ""))) return;

	if (req[RAW_BODY] !== undefined) return;

	// Not read here, though: reading now would make every request wait for,
	// and hold, its upload before routing and authorization, which reject most
	// bad requests without reading any body at all. Instead h3 is handed a
	// body that is read, under the cap, the first time a handler asks for it.
	let pending: Promise<Buffer> | undefined;
	Object.defineProperty(req, RAW_BODY, {
		configurable: true,
		enumerable: false,
		get() {
			pending ??= readCapped(req, limit, length).then((body) => body ?? tooLarge(event, limit));
			return pending;
		},
		set(value: Promise<Buffer>) {
			Object.defineProperty(req, RAW_BODY, { value, writable: true, configurable: true, enumerable: false });
		},
	});
});
