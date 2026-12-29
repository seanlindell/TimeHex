import { createServer, type Http2Server, type IncomingHttpHeaders, type ServerHttp2Session, type ServerHttp2Stream } from "node:http2";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApnsTransport, type ApnsRequest } from "~~/app/utils/server/push/ApnsTransport";

/** Runs against a real HTTP/2 server on this machine, standing in for Apple's. */

type Received = { headers: IncomingHttpHeaders; body: string };

let server: Http2Server;
let sessions: ServerHttp2Session[];
let received: Received[];
let answer: (stream: ServerHttp2Stream) => void;
let request: ApnsRequest;
let transport: ApnsTransport;

beforeEach(async () => {
	sessions = [];
	received = [];
	answer = (stream) => {
		stream.respond({ ":status": 200 });
		stream.end();
	};
	server = createServer();
	server.on("session", (session) => {
		sessions.push(session);
		session.on("error", () => {});
	});
	server.on("stream", (stream, headers) => {
		let body = "";
		stream.setEncoding("utf8");
		stream.on("error", () => {});
		stream.on("data", (chunk: string) => { body += chunk; });
		stream.on("end", () => {
			received.push({ headers, body });
			answer(stream);
		});
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));

	request = {
		origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
		deviceToken: "ab12",
		headers: { "authorization": "bearer x", "apns-topic": "net.timehex.app.push-type.liveactivity" },
		body: "{\"aps\":{\"event\":\"update\"}}",
	};
	transport = new ApnsTransport();
});

afterEach(async () => {
	vi.useRealTimers();
	for (const session of sessions) session.destroy();
	await new Promise((resolve) => server.close(resolve));
});

describe("ApnsTransport", () => {
	it("posts the payload to the device's path", async () => {
		expect(await transport.send(request)).toEqual({ status: 200, reason: null });

		expect(received).toHaveLength(1);
		expect(received[0]!.headers).toMatchObject({
			":method": "POST",
			":path": "/3/device/ab12",
			"authorization": "bearer x",
			"apns-topic": "net.timehex.app.push-type.liveactivity",
		});
		expect(received[0]!.body).toBe(request.body);
	});

	it("hands back Apple's reason", async () => {
		answer = (stream) => {
			stream.respond({ ":status": 410 });
			stream.end(JSON.stringify({ reason: "Unregistered", timestamp: 1 }));
		};
		expect(await transport.send(request)).toEqual({ status: 410, reason: "Unregistered" });
	});

	it("drops a reason that is not one of Apple's strings", async () => {
		for (const body of ["<html>", "null", JSON.stringify({ reason: "see /3/device/ab12" })]) {
			answer = (stream) => {
				stream.respond({ ":status": 502 });
				stream.end(body);
			};
			expect(await transport.send(request)).toEqual({ status: 502, reason: null });
		}
	});

	it("keeps one connection open for later pushes", async () => {
		await transport.send(request);
		await Promise.all([transport.send(request), transport.send(request)]);

		expect(received).toHaveLength(3);
		expect(sessions).toHaveLength(1);
	});

	it("connects again when the server has closed the connection", async () => {
		await transport.send(request);
		sessions[0]!.goaway();
		sessions[0]!.close();

		expect((await transport.send(request)).status).toBe(200);
		expect(sessions).toHaveLength(2);
	});

	it("retries once on a new connection when the open one turns out dead", async () => {
		await transport.send(request);
		answer = (stream) => {
			answer = (next) => {
				next.respond({ ":status": 200 });
				next.end();
			};
			stream.session!.destroy();
		};

		expect((await transport.send(request)).status).toBe(200);
		expect(sessions).toHaveLength(2);
	});

	it("rejects when the first connection fails, and works once the server is back", async () => {
		answer = (stream) => stream.session!.destroy();
		await expect(transport.send(request)).rejects.toThrow();
		expect(received).toHaveLength(1);

		answer = (stream) => {
			stream.respond({ ":status": 200 });
			stream.end();
		};
		expect((await transport.send(request)).status).toBe(200);
	});

	it("rejects when nothing listens there", async () => {
		await expect(transport.send({ ...request, origin: "http://127.0.0.1:1" })).rejects.toThrow();
	});

	it("gives up on a server that never answers", async () => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
		const asked = new Promise<void>((resolve) => { answer = () => resolve(); });

		const sending = expect(transport.send(request)).rejects.toThrow("did not answer in time");
		await asked;
		await vi.advanceTimersByTimeAsync(10_000);
		await sending;
	});
});
