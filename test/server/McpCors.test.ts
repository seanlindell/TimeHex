import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { createEvent } from "h3";
import { afterEach, expect, it, vi } from "vitest";
import mcpCors from "../../server/middleware/01.mcpCors";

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

const WEB_CLIENT = "https://assistant.example";

it("answers a web client's preflight, without credentials", async () => {
	const event = request("/mcp", "OPTIONS", WEB_CLIENT);

	expect(await mcpCors(event)).toBe("");
	const res = event.node.res;
	expect(res.statusCode).toBe(204);
	expect(res.getHeader("Access-Control-Allow-Origin")).toBe("*");
	expect(res.getHeader("Access-Control-Allow-Headers")).toBe("Authorization, *");
	expect(res.getHeader("Access-Control-Allow-Credentials")).toBeUndefined();
});

it("lets the page read the answer, and where to sign in", async () => {
	const event = request("/mcp", "POST", WEB_CLIENT);

	expect(await mcpCors(event)).toBeUndefined();
	expect(event.node.res.getHeader("Access-Control-Allow-Origin")).toBe("*");
	expect(event.node.res.getHeader("Access-Control-Expose-Headers")).toContain("WWW-Authenticate");
	expect(event.node.res.getHeader("Access-Control-Allow-Credentials")).toBeUndefined();
});

it.each([
	["the approval, which uses the session", "/api/auth/oauthapprove", WEB_CLIENT],
	["the approval page", "/oauth/authorize", WEB_CLIENT],
	["the API", "/api/tag/new", WEB_CLIENT],
	["a client that is not a browser", "/mcp", undefined],
])("leaves %s alone", async (_, path, origin) => {
	const event = request(path, "OPTIONS", origin);

	expect(await mcpCors(event)).toBeUndefined();
	expect(event.node.res.getHeader("Access-Control-Allow-Origin")).toBeUndefined();
});
