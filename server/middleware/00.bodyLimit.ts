import type { IncomingMessage } from "node:http";
import type { H3Event } from "h3";
import { DISCARD_REFUSED_BODY_DEADLINE_MS, DISCARD_REFUSED_BODY_UP_TO_BYTES, maxRequestBodyBytes } from "../utils/bodyLimit";

// Runs before every other middleware and every route (Nitro orders middleware
// by file name), so no handler ever buffers more than the cap in
// `server/utils/bodyLimit.ts`. Answers 413 with `data.code` "body_too_large".

const PAYLOAD_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

// h3 (1.x) keeps the promise of a request's raw body under this registry
// symbol and reuses it when a handler reads the body, so a body read
// here under the cap is read only once.
const RAW_BODY = Symbol.for("h3RawBody");

type RequestWithRawBody = IncomingMessage & { [RAW_BODY]?: Promise<Buffer> };

/**
 * `drained` when the whole body has been read (and dropped), so the client
 * has finished sending and reads the 413; otherwise the rest is left unread
 * and the connection closed (`DISCARD_REFUSED_BODY_UP_TO_BYTES`).
 */
function tooLarge(event: H3Event, limit: number, drained: boolean): never {
	if (!drained) setResponseHeader(event, "Connection", "close");
	throw createError({
		statusCode: 413,
		statusMessage: "Request body too large",
		data: { code: "body_too_large", maxBytes: limit },
	});
}

/**
 * Reads a refused body to its end and drops it, holding none of it: true
 * once it has ended, false when it fails or outlasts
 * `DISCARD_REFUSED_BODY_DEADLINE_MS`. Only called for a declared length at
 * most `DISCARD_REFUSED_BODY_UP_TO_BYTES`, which Node never delivers more
 * than.
 */
function discardBody(req: IncomingMessage): Promise<boolean> {
	if (req.readableEnded) return Promise.resolve(true);
	return new Promise((resolve) => {
		const deadline = setTimeout(() => {
			cleanup();
			resolve(false);
		}, DISCARD_REFUSED_BODY_DEADLINE_MS);
		const cleanup = () => {
			clearTimeout(deadline);
			req.off("data", onData);
			req.off("end", onEnd);
			req.off("error", onError);
		};
		function onData() {}
		function onEnd() {
			cleanup();
			resolve(true);
		}
		function onError() {
			cleanup();
			resolve(false);
		}
		req.on("data", onData).on("end", onEnd).on("error", onError);
	});
}

/** Where a read of unknown length starts; it grows by doubling, never past the cap. */
const INITIAL_BODY_BUFFER_BYTES = 16 * 1024;

/**
 * The body, or what became of it once it passed `limit`: the rest of it is
 * then read and dropped, holding none of it, until it ends (`drained`), or
 * until the whole upload passes `DISCARD_REFUSED_BODY_UP_TO_BYTES` or the
 * read outlasts `DISCARD_REFUSED_BODY_DEADLINE_MS`, where reading stops. Only a chunked body can pass `limit`; Node never delivers more than
 * a declared length.
 * Each fragment is copied into one buffer as it arrives rather than kept:
 * a fragment is a slice that pins the socket read it came from, so keeping
 * thousands of tiny ones (a deliberately fragmented upload) would hold far
 * more memory than the cap. This way the memory held is at most `limit`.
 *
 * The buffer grows with what has arrived, never ahead of it: a client that
 * declares a length and then sends a few bytes holds a few kilobytes, not
 * the length it promised. `expected`, a declared length already checked
 * against the cap, is a ceiling, so a small request holds no more than it
 * sent. Nothing is allocated before the first fragment.
 */
function readCapped(
	req: IncomingMessage,
	limit: number,
	expected?: number,
): Promise<Buffer | { overflowed: true; drained: boolean }> {
	return new Promise((resolve, reject) => {
		let body = Buffer.alloc(0);
		let size = 0;
		// Bytes received in all once past `limit`; the body itself is let go.
		let discarded: number | null = null;
		let deadline: ReturnType<typeof setTimeout> | undefined;
		const cleanup = () => {
			clearTimeout(deadline);
			req.off("data", onData);
			req.off("end", onEnd);
			req.off("error", onError);
		};
		function onData(chunk: Buffer) {
			if (discarded === null && size + chunk.length > limit) {
				discarded = size;
				body = Buffer.alloc(0);
				deadline = setTimeout(() => {
					cleanup();
					resolve({ overflowed: true, drained: false });
				}, DISCARD_REFUSED_BODY_DEADLINE_MS);
			}
			if (discarded !== null) {
				discarded += chunk.length;
				if (discarded > DISCARD_REFUSED_BODY_UP_TO_BYTES) {
					cleanup();
					resolve({ overflowed: true, drained: false });
				}
				return;
			}
			if (size + chunk.length > body.length) {
				const wanted = body.length === 0 ? INITIAL_BODY_BUFFER_BYTES : body.length * 2;
				// Its own memory, not a slice of Node's shared pool for small
				// buffers, which a small body would otherwise keep alive whole.
				const grown = Buffer.allocUnsafeSlow(Math.min(expected ?? limit, Math.max(wanted, size + chunk.length)));
				body.copy(grown, 0, 0, size);
				body = grown;
			}
			chunk.copy(body, size);
			size += chunk.length;
		}
		function onEnd() {
			cleanup();
			resolve(discarded === null ? body.subarray(0, size) : { overflowed: true, drained: true });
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
		if (!Number.isFinite(length) || length > limit) {
			tooLarge(event, limit, length <= DISCARD_REFUSED_BODY_UP_TO_BYTES && (await discardBody(req)));
		}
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
			pending ??= readCapped(req, limit, length).then((body) =>
				Buffer.isBuffer(body) ? body : tooLarge(event, limit, body.drained));
			return pending;
		},
		set(value: Promise<Buffer>) {
			Object.defineProperty(req, RAW_BODY, { value, writable: true, configurable: true, enumerable: false });
		},
	});
});
