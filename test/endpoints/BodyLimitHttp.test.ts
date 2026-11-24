import http from "node:http";
import type { AddressInfo } from "node:net";
import { createApp, createError, defineEventHandler, readBody, setResponseHeader, toNodeListener } from "h3";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { DISCARD_REFUSED_BODY_UP_TO_BYTES, UNAUTHENTICATED_MAX_BODY_BYTES } from "~~/server/utils/bodyLimit";

// The body limit over a real socket. Answering 413 before an oversized upload
// has been sent, and then closing the connection under the client still
// sending it, resets it, and the client often never sees the 413 (the
// browser suite's 2 MiB sign-in post did exactly that). These clients send
// `Connection: close` (no agent), so the server closes after every answer.
// Each case runs repeatedly, since a reset is a race.

vi.stubGlobal("defineEventHandler", defineEventHandler);
vi.stubGlobal("setResponseHeader", setResponseHeader);
vi.stubGlobal("createError", createError);

const bodyLimit = (await import("~~/server/middleware/00.bodyLimit")).default;

let server: http.Server;
let port: number;

beforeAll(async () => {
	const app = createApp();
	app.use(bodyLimit);
	app.use("/api/auth/login", defineEventHandler(async (event) => ({ read: JSON.stringify(await readBody(event)).length })));
	server = http.createServer(toNodeListener(app));
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
	server.closeAllConnections();
	await new Promise((resolve) => server.close(resolve));
});

/** Posts `size` bytes of JSON, declared or chunked, in 64 KiB writes. */
function post(size: number, declared: boolean): Promise<{ status: number; body: string }> {
	const payload = Buffer.from(JSON.stringify({ password: "x".repeat(Math.max(0, size - 16)) }));
	return new Promise((resolve, reject) => {
		const req = http.request({
			host: "127.0.0.1",
			port,
			method: "POST",
			path: "/api/auth/login",
			agent: false,
			headers: { "content-type": "application/json", ...(declared ? { "content-length": String(payload.length) } : {}) },
		}, (res) => {
			let body = "";
			res.setEncoding("utf8").on("data", (chunk) => (body += chunk)).on("end", () =>
				resolve({ status: res.statusCode ?? 0, body }));
		});
		req.on("error", reject);
		const step = 64 * 1024;
		let offset = 0;
		const writeMore = () => {
			while (offset < payload.length) {
				const ok = req.write(payload.subarray(offset, offset + step));
				offset += step;
				if (!ok) return void req.once("drain", writeMore);
			}
			req.end();
		};
		writeMore();
	});
}

describe("request body limit over HTTP", () => {
	it.each([
		["declared", true],
		["chunked", false],
	])("answers a %s body a little over the cap with its 413, every time", async (_name, declared) => {
		for (let attempt = 0; attempt < 15; attempt++) {
			const response = await post(2 * 1024 * 1024, declared);
			expect(response.status).toBe(413);
			expect(JSON.parse(response.body)).toMatchObject({ data: { code: "body_too_large", maxBytes: UNAUTHENTICATED_MAX_BODY_BYTES } });
		}
	});

	it("still reads a body within the cap", async () => {
		const response = await post(1024, false);
		expect(response.status).toBe(200);
	});

	it("answers a declared body past the discard bound without waiting for it", async () => {
		const response = await new Promise<{ status: number }>((resolve, reject) => {
			// Declared only: the client sends no body, so nothing races the 413.
			const req = http.request({
				host: "127.0.0.1",
				port,
				method: "POST",
				path: "/api/auth/login",
				agent: false,
				headers: { "content-type": "application/json", "content-length": String(DISCARD_REFUSED_BODY_UP_TO_BYTES + 1) },
			}, (res) => {
				res.resume();
				resolve({ status: res.statusCode ?? 0 });
			});
			req.on("error", reject);
			req.flushHeaders();
		});
		expect(response.status).toBe(413);
	});
});
