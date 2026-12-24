import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { createEvent } from "h3";
import { afterEach, expect, it, vi } from "vitest";
import extensionCors from "../../server/middleware/01.extensionCors";

afterEach(() => {
	vi.unstubAllGlobals();
});

function request(path: string, method: string, origin?: string) {
	vi.stubGlobal("useRuntimeConfig", () => ({ app: { baseURL: "/" } }));
	const req = new IncomingMessage(new Socket());
	req.url = path;
	req.method = method;
	if (origin !== undefined) req.headers.origin = origin;
	return createEvent(req, new ServerResponse(req));
}

const EXTENSION = "chrome-extension://abcdefghijklmnopabcdefghijklmnop";

it("answers an extension's preflight for the API, without credentials", async () => {
	const event = request("/api/flow/new", "OPTIONS", EXTENSION);

	expect(await extensionCors(event)).toBe("");
	const res = event.node.res;
	expect(res.statusCode).toBe(204);
	expect(res.getHeader("Access-Control-Allow-Origin")).toBe(EXTENSION);
	expect(res.getHeader("Access-Control-Allow-Headers")).toBe("Authorization, Content-Type");
	expect(res.getHeader("Access-Control-Allow-Methods")).toBe("GET, POST");
	expect(res.getHeader("Access-Control-Allow-Credentials")).toBeUndefined();
	expect(res.getHeader("Vary")).toBe("Origin");
});

it("marks an extension's API response readable and lets the handler run", async () => {
	const event = request("/api/flow/current", "GET", "moz-extension://0a1b2c3d-4e5f-6789-abcd-ef0123456789");

	expect(await extensionCors(event)).toBeUndefined();
	expect(event.node.res.getHeader("Access-Control-Allow-Origin")).toBe("moz-extension://0a1b2c3d-4e5f-6789-abcd-ef0123456789");
	expect(event.node.res.getHeader("Access-Control-Allow-Credentials")).toBeUndefined();
});

it.each([
	["a web page", "/api/flow/new", "https://attacker.example"],
	["an opaque origin", "/api/flow/new", "null"],
	["no origin", "/api/flow/new", undefined],
	["a page outside the API", "/dashboard", EXTENSION],
])("leaves %s alone", async (_, path, origin) => {
	const event = request(path, "OPTIONS", origin);

	expect(await extensionCors(event)).toBeUndefined();
	expect(event.node.res.getHeader("Access-Control-Allow-Origin")).toBeUndefined();
});
