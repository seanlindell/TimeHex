import { PassThrough } from "node:stream";
import { readBody } from "h3";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	DEFAULT_MAX_BODY_BYTES,
	DISCARD_REFUSED_BODY_DEADLINE_MS,
	DISCARD_REFUSED_BODY_UP_TO_BYTES,
	UNAUTHENTICATED_MAX_BODY_BYTES,
	maxRequestBodyBytes,
	IMPORT_MAX_BODY_BYTES,
} from "~~/server/utils/bodyLimit";

// Hackathon security review S3: h3 buffers a whole request body with no
// limit, and the sign-in routes read theirs before any rate limit, so an
// unauthenticated client could post gigabytes. The middleware below runs
// before every route.

const setResponseHeader = vi.fn();

class MockHttpError extends Error {
	statusCode: number;
	data: unknown;
	constructor(input: { statusCode: number; statusMessage: string; data: unknown }) {
		super(input.statusMessage);
		this.statusCode = input.statusCode;
		this.data = input.data;
	}
}

vi.stubGlobal("defineEventHandler", (handler: unknown) => handler);
vi.stubGlobal("setResponseHeader", setResponseHeader);
vi.stubGlobal("createError", (input: { statusCode: number; statusMessage: string; data: unknown }) => new MockHttpError(input));

const bodyLimit = (await import("~~/server/middleware/00.bodyLimit")).default as unknown as (
	event: unknown,
) => Promise<void>;

const RAW_BODY = Symbol.for("h3RawBody");

function requestTo(path: string, headers: Record<string, string>, method = "POST") {
	const req = Object.assign(new PassThrough(), { headers }) as PassThrough & {
		headers: Record<string, string>;
		[RAW_BODY]?: Promise<Buffer>;
	};
	return { event: { method, path, node: { req } }, req };
}

describe("request body limit", () => {
	beforeEach(() => vi.clearAllMocks());

	it("gives the unauthenticated sign-in and email routes a lower cap, and the import a higher one", () => {
		expect(maxRequestBodyBytes("/api/auth/login")).toBe(UNAUTHENTICATED_MAX_BODY_BYTES);
		expect(maxRequestBodyBytes("/api/email/forgotPassword?x=1")).toBe(UNAUTHENTICATED_MAX_BODY_BYTES);
		expect(maxRequestBodyBytes("/api/entry/create")).toBe(DEFAULT_MAX_BODY_BYTES);
		expect(maxRequestBodyBytes("/api/authority")).toBe(DEFAULT_MAX_BODY_BYTES);
		expect(maxRequestBodyBytes("/api/user/import/toggl/commit")).toBe(IMPORT_MAX_BODY_BYTES);
		expect(maxRequestBodyBytes("/api/user/delete")).toBe(DEFAULT_MAX_BODY_BYTES);
	});

	it("refuses a declared length over the cap with 413, before reading any of it", async () => {
		const { event, req } = requestTo("/api/auth/login", { "content-length": String(50 * 1024 * 1024) });
		const read = vi.spyOn(req, "on");

		await expect(bodyLimit(event)).rejects.toMatchObject({ statusCode: 413, data: { code: "body_too_large" } });
		expect(read).not.toHaveBeenCalled();
		expect(setResponseHeader).toHaveBeenCalledWith(event, "Connection", "close");
	});

	it("reads and drops a moderately oversized declared body before its 413, so the client reads it", async () => {
		const { event, req } = requestTo("/api/auth/login", { "content-length": String(2 * 1024 * 1024) });

		const refusing = bodyLimit(event);
		const settled = vi.fn();
		void refusing.catch(settled);
		req.write(Buffer.alloc(1024 * 1024));
		await new Promise((resolve) => setImmediate(resolve));
		// Still uploading: no answer yet.
		expect(settled).not.toHaveBeenCalled();
		req.end(Buffer.alloc(1024 * 1024));

		await expect(refusing).rejects.toMatchObject({ statusCode: 413, data: { code: "body_too_large" } });
		expect(setResponseHeader).not.toHaveBeenCalled();
		expect(req.listenerCount("data")).toBe(0);
	});

	it("stops waiting for a stalled refused body at the deadline and closes the connection", async () => {
		vi.useFakeTimers();
		try {
			const declared = requestTo("/api/auth/login", { "content-length": String(2 * 1024 * 1024) });
			const refusing = bodyLimit(declared.event);
			declared.req.write(Buffer.alloc(1024));
			const declaredRefusal = expect(refusing).rejects.toMatchObject({ statusCode: 413 });
			await vi.advanceTimersByTimeAsync(DISCARD_REFUSED_BODY_DEADLINE_MS);
			await declaredRefusal;
			expect(setResponseHeader).toHaveBeenCalledWith(declared.event, "Connection", "close");
			expect(declared.req.listenerCount("data")).toBe(0);

			const chunked = requestTo("/api/auth/login", { "transfer-encoding": "chunked" });
			await bodyLimit(chunked.event);
			const reading = chunked.req[RAW_BODY]!;
			chunked.req.write(Buffer.alloc(UNAUTHENTICATED_MAX_BODY_BYTES + 1));
			await vi.advanceTimersByTimeAsync(0);
			const chunkedRefusal = expect(reading).rejects.toMatchObject({ statusCode: 413 });
			await vi.advanceTimersByTimeAsync(DISCARD_REFUSED_BODY_DEADLINE_MS);
			await chunkedRefusal;
			expect(setResponseHeader).toHaveBeenCalledWith(chunked.event, "Connection", "close");
			expect(chunked.req.listenerCount("data")).toBe(0);
		} finally {
			vi.useRealTimers();
		}
	});

	it("closes the connection for a declared body it does not read: past the discard bound, unreadable, or failed", async () => {
		const pastIt = requestTo("/api/entry/create", { "content-length": String(DISCARD_REFUSED_BODY_UP_TO_BYTES + 1) });
		const read = vi.spyOn(pastIt.req, "on");
		await expect(bodyLimit(pastIt.event)).rejects.toMatchObject({ statusCode: 413 });
		expect(read).not.toHaveBeenCalled();
		expect(setResponseHeader).toHaveBeenCalledWith(pastIt.event, "Connection", "close");

		const unreadable = requestTo("/api/entry/create", { "content-length": "lots" });
		await expect(bodyLimit(unreadable.event)).rejects.toMatchObject({ statusCode: 413 });
		expect(setResponseHeader).toHaveBeenCalledWith(unreadable.event, "Connection", "close");

		const failed = requestTo("/api/entry/create", { "content-length": String(2 * 1024 * 1024) });
		const refusing = bodyLimit(failed.event);
		failed.req.destroy(new Error("aborted"));
		await expect(refusing).rejects.toMatchObject({ statusCode: 413 });
		expect(setResponseHeader).toHaveBeenCalledWith(failed.event, "Connection", "close");
	});

	it("reads nothing of a declared length within the cap until a handler asks for it", async () => {
		const { event, req } = requestTo("/api/entry/create", { "content-length": "512" });
		const read = vi.spyOn(req, "on");

		await expect(bodyLimit(event)).resolves.toBeUndefined();
		expect(read).not.toHaveBeenCalled();
	});

	// Node stops at the declared length, but h3's own reader would keep each
	// fragment that length arrives in.
	it("copies a fragmented body of declared length into one buffer of its own", async () => {
		const length = 40 * 1024;
		const { event, req } = requestTo("/api/entry/create", { "content-length": String(length) });
		await bodyLimit(event);
		const reading = req[RAW_BODY]!;

		const backing = Buffer.alloc(64 * 1024, "y");
		for (let i = 0; i < length; i++) req.write(backing.subarray(i, i + 1));
		req.end();

		const body = await reading;
		expect(body.length).toBe(length);
		expect(body.buffer).not.toBe(backing.buffer);
	});

	// The buffer a handler's body keeps alive while it runs: no bigger than
	// the declared length, and nothing at all before the first fragment.
	it("sizes the buffer to a small declared length rather than a fixed start", async () => {
		const { event, req } = requestTo("/api/entry/create", { "content-length": "7" });
		await bodyLimit(event);
		const reading = req[RAW_BODY]!;
		req.write(Buffer.from('{"a"'));
		req.end(Buffer.from(":1}"));

		const body = await reading;
		expect(body.toString()).toBe('{"a":1}');
		expect(body.buffer.byteLength).toBeLessThanOrEqual(7);
	});

	// A client can declare the cap and then send almost nothing, on as many
	// connections as it likes: the buffer must follow what arrived.
	it("grows the buffer with the bytes received, not the length declared", async () => {
		const allocations = vi.spyOn(Buffer, "allocUnsafeSlow");
		try {
			const { event, req } = requestTo("/api/entry/create", { "content-length": String(DEFAULT_MAX_BODY_BYTES) });
			await bodyLimit(event);
			const reading = req[RAW_BODY]!;
			req.write(Buffer.from("{"));
			await new Promise((resolve) => setImmediate(resolve));
			expect(allocations.mock.calls.map(([size]) => size)).toEqual([16 * 1024]);

			req.end(Buffer.alloc(DEFAULT_MAX_BODY_BYTES - 1, " "));
			expect((await reading).length).toBe(DEFAULT_MAX_BODY_BYTES);
			expect(Math.max(...allocations.mock.calls.map(([size]) => size))).toBe(DEFAULT_MAX_BODY_BYTES);
		} finally {
			allocations.mockRestore();
		}
	});

	it("leaves an empty declared body to h3, which reads it as no body", async () => {
		const { event, req } = requestTo("/api/entry/create", { "content-length": "0", "content-type": "application/json" });

		await bodyLimit(event);

		expect(req[RAW_BODY]).toBeUndefined();
		await expect(readBody(event as never)).resolves.toBeUndefined();
	});

	it("reads nothing of a chunked body until a handler asks for it", async () => {
		const { event, req } = requestTo("/api/entry/create", { "transfer-encoding": "chunked" });
		const read = vi.spyOn(req, "on");

		// A route that refuses the request first (no session, say) never pays
		// for the upload.
		await expect(bodyLimit(event)).resolves.toBeUndefined();
		expect(read).not.toHaveBeenCalled();
	});

	it("counts a chunked body as the handler reads it and refuses it once it passes the cap", async () => {
		const { event, req } = requestTo("/api/auth/login", { "transfer-encoding": "chunked" });
		await bodyLimit(event);

		const reading = req[RAW_BODY]!;
		req.write(Buffer.alloc(UNAUTHENTICATED_MAX_BODY_BYTES));
		req.write(Buffer.alloc(1));
		// The rest is read and dropped before the 413, so the connection is
		// kept and the client, done uploading, reads it.
		req.end(Buffer.alloc(1024));

		await expect(reading).rejects.toMatchObject({ statusCode: 413, data: { code: "body_too_large" } });
		expect(setResponseHeader).not.toHaveBeenCalled();
	});

	it("stops reading a chunked body past the discard bound and closes the connection", async () => {
		const { event, req } = requestTo("/api/auth/login", { "transfer-encoding": "chunked" });
		await bodyLimit(event);

		const reading = req[RAW_BODY]!;
		const chunk = Buffer.alloc(1024 * 1024);
		for (let sent = 0; sent <= DISCARD_REFUSED_BODY_UP_TO_BYTES; sent += chunk.length) req.write(chunk);

		await expect(reading).rejects.toMatchObject({ statusCode: 413 });
		expect(setResponseHeader).toHaveBeenCalledWith(event, "Connection", "close");
		expect(req.listenerCount("data")).toBe(0);
	});

	it("hands a chunked body within the cap to h3, read once however often it is asked for", async () => {
		const { event, req } = requestTo("/api/entry/create", { "transfer-encoding": "chunked" });
		await bodyLimit(event);

		const first = req[RAW_BODY]!;
		req.end(Buffer.from('{"a":1}'));

		expect((await first).toString()).toBe('{"a":1}');
		expect(req[RAW_BODY]).toBe(first);
	});

	// A fragment is a slice pinning the socket read it came from; keeping
	// thousands of tiny ones would hold far more memory than the cap.
	it("copies a fragmented body into one buffer that holds none of the fragments", async () => {
		const { event, req } = requestTo("/api/entry/create", { "transfer-encoding": "chunked" });
		await bodyLimit(event);
		const reading = req[RAW_BODY]!;

		const backing = Buffer.alloc(64 * 1024, "x");
		for (let i = 0; i < 40 * 1024; i++) req.write(backing.subarray(i, i + 1));
		req.end();

		const body = await reading;
		expect(body.length).toBe(40 * 1024);
		expect(body.every((byte) => byte === "x".charCodeAt(0))).toBe(true);
		// Its own memory, not a view onto the socket's.
		expect(body.buffer).not.toBe(backing.buffer);
	});

	it("works with h3's own body reader", async () => {
		const small = requestTo("/api/entry/create", { "transfer-encoding": "chunked", "content-type": "application/json" });
		await bodyLimit(small.event);
		const parsing = readBody(small.event as never);
		small.req.end(Buffer.from('{"a":1}'));
		await expect(parsing).resolves.toEqual({ a: 1 });

		const declared = requestTo("/api/entry/create", { "content-length": "7", "content-type": "application/json" });
		await bodyLimit(declared.event);
		const parsingDeclared = readBody(declared.event as never);
		declared.req.end(Buffer.from('{"b":2}'));
		await expect(parsingDeclared).resolves.toEqual({ b: 2 });

		const large = requestTo("/api/auth/login", { "transfer-encoding": "chunked", "content-type": "application/json" });
		await bodyLimit(large.event);
		const refusing = readBody(large.event as never);
		large.req.end(Buffer.alloc(UNAUTHENTICATED_MAX_BODY_BYTES + 1));
		await expect(refusing).rejects.toMatchObject({ statusCode: 413 });
	});

	it("leaves requests without a body alone", async () => {
		const { event } = requestTo("/api/entry/today", { "content-length": String(10 * 1024 * 1024) }, "GET");

		await expect(bodyLimit(event)).resolves.toBeUndefined();
	});
});
