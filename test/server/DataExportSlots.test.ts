import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { createError, createEvent, setResponseHeader, setResponseHeaders } from "h3";
import { expect, it, vi } from "vitest";
import { sendDataExport } from "../../server/utils/sendDataExport";

vi.stubGlobal("getClientIp", () => "127.0.0.1");
vi.stubGlobal("createError", createError);
vi.stubGlobal("setResponseHeader", setResponseHeader);
vi.stubGlobal("setResponseHeaders", setResponseHeaders);

function event() {
	const req = new IncomingMessage(new Socket());
	const request = createEvent(req, new ServerResponse(req));
	request.context.container = { resolve: () => ({ consume: async () => ({ Allowed: true }) }) };
	return request;
}

const file = { Body: "{}", FileName: "export.json", ContentType: "application/json" };
const user = (id: number) => ({ id }) as Parameters<typeof sendDataExport>[1];

it("admits at most two concurrent builds across formats, one per account", async () => {
	let finish!: () => void;
	const held = new Promise<void>((done) => { finish = done; });
	const build = vi.fn(async () => {
		await held;
		return file;
	});
	const events = Array.from({ length: 10 }, () => event());
	const requests = events.map((request, i) => sendDataExport(request, user(i + 1), build));
	const results = Promise.allSettled(requests);
	await Promise.resolve();
	finish();
	const settled = await results;
	expect(build).toHaveBeenCalledTimes(2);
	expect(settled.filter(result => result.status === "fulfilled")).toHaveLength(2);
	for (const [index, result] of settled.entries()) {
		if (result.status === "rejected") {
			expect(result.reason).toMatchObject({ statusCode: 503 });
			expect(events[index]!.node.res.getHeader("Retry-After")).toBe(30);
		}
	}
});

it("holds the account slot through a disconnect and releases it on failure", async () => {
	const request = event();
	let finish!: () => void;
	const held = new Promise<void>((done) => { finish = done; });
	const running = sendDataExport(request, user(1), async () => {
		await held;
		throw new Error("compression failed");
	});
	await Promise.resolve();
	request.node.res.emit("close");
	const other = event();
	const consume = vi.fn();
	other.context.container = { resolve: () => ({ consume }) };
	try {
		await expect(sendDataExport(other, user(1), async () => file)).rejects.toMatchObject({ statusCode: 503 });
		expect(consume).not.toHaveBeenCalled();
		expect(await sendDataExport(event(), user(2), async () => file)).toBe(file.Body);
	} finally {
		finish();
		await expect(running).rejects.toThrow("compression failed");
	}
	expect(await sendDataExport(event(), user(1), async () => file)).toBe(file.Body);
});

it("releases the slot after an hourly refusal and preserves the rate limit response", async () => {
	const request = event();
	request.context.container = { resolve: () => ({ consume: async () => ({ Allowed: false, RetryAfterSeconds: 75 }) }) };
	const build = vi.fn(async () => file);
	await expect(sendDataExport(request, user(1), build)).rejects.toMatchObject({ statusCode: 429 });
	expect(request.node.res.getHeader("Retry-After")).toBe(75);
	expect(build).not.toHaveBeenCalled();
	expect(await sendDataExport(event(), user(1), build)).toBe(file.Body);
});
