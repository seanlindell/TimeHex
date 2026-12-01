import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { createError, createEvent } from "h3";
import { afterEach, expect, it, vi } from "vitest";

import errorHandler from "../../server/error-handler.mjs";

const nuxtRenderer = vi.hoisted(() => vi.fn());
vi.mock("#timehex-nuxt-error-handler", () => ({ default: nuxtRenderer }));

function makeEvent() {
	const req = new IncomingMessage(new Socket());
	const res = new ServerResponse(req);
	const send = vi.spyOn(res, "end");
	return { event: createEvent(req, res), res, send };
}

afterEach(() => {
	vi.restoreAllMocks();
	nuxtRenderer.mockReset();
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
