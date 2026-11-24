import http from "node:http";
import { expect, test } from "./support/fixtures";

// The request body cap (server/middleware/00.bodyLimit.ts) on the built
// server: an oversized body is refused before any route reads it, including
// the unauthenticated sign-in routes, while ordinary requests are untouched.
//
// The 413 has to reach a client still uploading. Answering and then closing
// the connection under it resets the connection, and the client often never
// sees the 413, so the server reads a moderately oversized body to its end
// first. The raw clients below send `Connection: close` (no agent), so the
// server closes after each answer, and each case runs repeatedly, since a
// reset is a race.

/** Posts about `size` bytes of JSON to the sign-in route, declared or chunked, in 64 KiB writes. */
function rawPost(baseURL: string, workerIp: string, size: number, declared: boolean): Promise<{ status: number; body: string }> {
	const url = new URL("/api/auth/login", baseURL);
	const payload = Buffer.from(JSON.stringify({ email: "a@example.com", password: "x".repeat(size) }));
	return new Promise((resolve, reject) => {
		const req = http.request(url, {
			method: "POST",
			agent: false,
			headers: {
				"content-type": "application/json",
				"x-forwarded-for": workerIp,
				...(declared ? { "content-length": String(payload.length) } : {}),
			},
		}, (res) => {
			let body = "";
			res.setEncoding("utf8").on("data", (chunk) => (body += chunk)).on("end", () => resolve({ status: res.statusCode ?? 0, body }));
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

test.describe("request body limit", () => {
	test("an oversized body to a sign-in route is refused with 413", async ({ request }) => {
		const response = await request.post("/api/auth/login", {
			headers: { "content-type": "application/json" },
			data: JSON.stringify({ email: "a@example.com", password: "x".repeat(2 * 1024 * 1024) }),
		});

		expect(response.status()).toBe(413);
	});

	for (const declared of [true, false]) {
		test(`a ${declared ? "declared" : "chunked"} oversized upload reads its 413 even when the client closes`, async ({ baseURL, workerIp }) => {
			for (let attempt = 0; attempt < 10; attempt++) {
				const response = await rawPost(baseURL!, workerIp, 2 * 1024 * 1024, declared);
				expect(response.status).toBe(413);
				expect(JSON.parse(response.body)).toMatchObject({ data: { code: "body_too_large", maxBytes: 64 * 1024 } });
			}
		});
	}

	test("an ordinary sign-in body still reaches the route", async ({ request }) => {
		const response = await request.post("/api/auth/login", {
			data: { email: `nobody-${Date.now()}@example.com`, password: "wrong-password" },
		});

		expect(response.status()).toBe(200);
		expect((await response.json()).Success).toBe(false);
	});
});
