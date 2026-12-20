import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { createError, createEvent, setResponseHeader, setResponseHeaders } from "h3";
import { expect, it, vi } from "vitest";
import { EXPORT_RETRY_SECONDS, MAX_EXPORT_BUILDS, sendDataExport } from "../../server/utils/sendDataExport";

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

it("admits a bounded number of concurrent builds across accounts", async () => {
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
	expect(build).toHaveBeenCalledTimes(MAX_EXPORT_BUILDS);
	expect(settled.filter(result => result.status === "fulfilled")).toHaveLength(MAX_EXPORT_BUILDS);
	for (const [index, result] of settled.entries()) {
		if (result.status === "rejected") {
			expect(result.reason).toMatchObject({ statusCode: 503, data: { code: "export_busy", retryAfterSeconds: EXPORT_RETRY_SECONDS } });
			expect(events[index]!.node.res.getHeader("Retry-After")).toBe(EXPORT_RETRY_SECONDS);
		}
	}
});

it("holds the build slot through a disconnect and releases it on failure", async () => {
	const request = event();
	let finish!: () => void;
	const held = new Promise<void>((done) => { finish = done; });
	const running = sendDataExport(request, user(1), async () => {
		await held;
		throw new Error("compression failed");
	});
	await Promise.resolve();
	request.node.res.emit("close");
	const second = sendDataExport(event(), user(1), async () => {
		await held;
		return file;
	});
	await Promise.resolve();
	const other = event();
	const consume = vi.fn();
	other.context.container = { resolve: () => ({ consume }) };
	try {
		await expect(sendDataExport(other, user(1), async () => file)).rejects.toMatchObject({ statusCode: 503, data: { code: "export_busy", retryAfterSeconds: EXPORT_RETRY_SECONDS } });
		expect(consume).not.toHaveBeenCalled();
	} finally {
		finish();
		await second;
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

it("allows one account to download JSON and CSV together", async () => {
	const zip = { Body: new Uint8Array([80, 75]), FileName: "export.zip", ContentType: "application/zip" };
	const jsonRequest = event();
	const csvRequest = event();
	const downloads = await Promise.allSettled([
		sendDataExport(jsonRequest, user(1), async () => file),
		sendDataExport(csvRequest, user(1), async () => zip),
		sendDataExport(event(), user(1), async () => file),
		sendDataExport(event(), user(2), async () => file),
	]);
	expect(downloads).toEqual([
		{ status: "fulfilled", value: file.Body },
		{ status: "fulfilled", value: zip.Body },
		{ status: "rejected", reason: expect.objectContaining({ statusCode: 503 }) },
		{ status: "fulfilled", value: file.Body },
	]);
	for (const [request, attachment] of [[jsonRequest, file], [csvRequest, zip]] as const) {
		expect(request.node.res.getHeader("Cache-Control")).toBe("no-store");
		expect(request.node.res.getHeader("Content-Type")).toBe(attachment.ContentType);
		expect(request.node.res.getHeader("Content-Disposition")).toBe(`attachment; filename="${attachment.FileName}"`);
	}
});

it("keeps all build slots free while hourly refusals are pending", async () => {
	let finish!: () => void;
	const held = new Promise<void>((done) => { finish = done; });
	const build = vi.fn(async () => file);
	const refused = Promise.allSettled([1, 2].map((id) => {
		const request = event();
		request.context.container = { resolve: () => ({
			consume: async () => {
				await held;
				return { Allowed: false, RetryAfterSeconds: 75 };
			},
		}) };
		return sendDataExport(request, user(id), build);
	}));
	try {
		await Promise.all([3, 4, 5].map(id => sendDataExport(event(), user(id), build)));
		expect(build).toHaveBeenCalledTimes(MAX_EXPORT_BUILDS);
	} finally {
		finish();
		for (const result of await refused) {
			expect(result).toMatchObject({ status: "rejected", reason: { statusCode: 429 } });
		}
	}
});
