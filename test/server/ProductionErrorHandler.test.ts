import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { createError, createEvent } from "h3";
import { afterEach, expect, it, vi } from "vitest";

import errorHandler from "../../server/error-handler.mjs";

const nuxtRenderer = vi.hoisted(() => vi.fn());
const useRuntimeConfig = vi.hoisted(() => vi.fn(() => ({ app: { baseURL: "/" } })));
vi.mock("#timehex-nuxt-error-handler", () => ({ default: nuxtRenderer }));
vi.mock("nitropack/runtime", () => ({ useRuntimeConfig }));

function makeEvent() {
	const req = new IncomingMessage(new Socket());
	const res = new ServerResponse(req);
	const send = vi.spyOn(res, "end");
	return { event: createEvent(req, res), res, send };
}

afterEach(() => {
	vi.restoreAllMocks();
	nuxtRenderer.mockReset();
	useRuntimeConfig.mockReset();
	useRuntimeConfig.mockReturnValue({ app: { baseURL: "/" } });
});

it("uses the quiet Nitro renderer when Nuxt delegates an API error response", async () => {
	const { event, res, send } = makeEvent();
	const error = createError({ statusCode: 403, statusMessage: "Forbidden", data: { code: "Denied" } });
	const body = { statusCode: 403, data: { code: "Denied" } };
	const defaultHandler = vi.fn().mockReturnValue({
		status: 403,
		statusText: "Forbidden",
		headers: { "content-type": "application/json" },
		body,
	});

	await errorHandler(error, event, { defaultHandler });

	expect(defaultHandler).toHaveBeenCalledWith(error, event, { silent: true });
	expect(res.statusCode).toBe(403);
	expect(send).toHaveBeenCalledWith(JSON.stringify(body, null, 2));
});

it("falls back to a generic response if the renderer throws", async () => {
	const { event, res, send } = makeEvent();
	const error = createError({ statusCode: 500, message: "failed query with a private value" });
	const log = vi.spyOn(console, "error").mockImplementation(() => {});
	nuxtRenderer.mockRejectedValueOnce(new Error("some private detail"));
	const defaultHandler = vi.fn();

	await errorHandler(error, event, { defaultHandler });

	expect(defaultHandler).not.toHaveBeenCalled();
	expect(res.statusCode).toBe(500);
	expect(send).toHaveBeenCalledWith(expect.stringContaining("Server Error"));
	expect(JSON.stringify(send.mock.calls)).not.toContain("private");
	expect(JSON.stringify(log.mock.calls)).not.toContain("private");
});

it("correlates an unhandled error with its response and logs only the registered route", async () => {
	const { event, res } = makeEvent();
	event.node.req.method = "POST";
	event.node.req.url = "/api/example/private-segment?token=private-token";
	event.context.matchedRoute = { path: "/api/example/:id", handlers: {} };
	event.node.req.headers["x-request-id"] = "private-client-header";
	const cause = new TypeError("private-detail\n    at private-stack-content");
	const error = createError({ statusCode: 500, cause });
	const log = vi.spyOn(console, "error").mockImplementation(() => {});
	const defaultHandler = vi.fn().mockReturnValue({
		status: 500,
		statusText: "Server Error",
		headers: { "content-type": "application/json" },
		body: { statusCode: 500 },
	});

	await errorHandler(error, event, { defaultHandler });

	const requestId = res.getHeader("x-request-id");
	expect(requestId).toMatch(/^[0-9a-f-]{36}$/);
	expect(log.mock.calls).toEqual([[{
		name: "TypeError",
		message: "HTTP request failed (POST /api/example/:id)",
		code: 500,
		requestId,
	}]]);
});

it("redirects 404s outside the runtime baseURL to the runtime prefix, not a stale build-time prefix (PLAT-10)", async () => {
	useRuntimeConfig.mockReturnValue({ app: { baseURL: "/runtime-canary/" } });
	const { event, res } = makeEvent();
	event.node.req.url = "/openapi.json?v=1";
	event.node.req.headers.host = "localhost:3000";
	const error = createError({ statusCode: 404, statusMessage: "Not Found" });
	// Simulate Nitro's build-time defaultHandler baked with `/build-canary/`.
	const defaultHandler = vi.fn().mockReturnValue({
		status: 302,
		statusText: "Found",
		headers: { location: "/build-canary/openapi.json?v=1" },
		body: "Redirecting...",
	});

	await errorHandler(error, event, { defaultHandler });

	expect(res.statusCode).toBe(302);
	expect(res.getHeader("location")).toBe("/runtime-canary/openapi.json?v=1");
});

it("redirects a bare runtime prefix to its trailing-slash path instead of duplicating it (PLAT-10)", async () => {
	useRuntimeConfig.mockReturnValue({ app: { baseURL: "/runtime-canary/" } });
	const { event, res } = makeEvent();
	event.node.req.url = "/runtime-canary";
	event.node.req.headers.host = "localhost:3000";
	const error = createError({ statusCode: 404, statusMessage: "Not Found" });
	const defaultHandler = vi.fn();

	await errorHandler(error, event, { defaultHandler });

	expect(res.statusCode).toBe(302);
	expect(res.getHeader("location")).toBe("/runtime-canary/");
});

it("suppresses a stale build-time 302 when a 404 already falls under the runtime baseURL (PLAT-10)", async () => {
	useRuntimeConfig.mockReturnValue({ app: { baseURL: "/runtime-canary/" } });
	const { event, res, send } = makeEvent();
	event.node.req.url = "/runtime-canary/missing";
	event.node.req.headers.host = "localhost:3000";
	const error = createError({ statusCode: 404, statusMessage: "Not Found" });
	// Nitro baked with `/build-canary/` would try to redirect `/runtime-canary/missing` to `/build-canary/...`.
	const defaultHandler = vi.fn().mockReturnValue({
		status: 302,
		statusText: "Found",
		headers: { location: "/build-canary/runtime-canary/missing" },
		body: "Redirecting...",
	});

	await errorHandler(error, event, { defaultHandler });

	expect(res.statusCode).toBe(404);
	expect(res.getHeader("location")).toBeUndefined();
	expect(send).toHaveBeenCalledWith(expect.stringContaining('"statusCode": 404'));
});
