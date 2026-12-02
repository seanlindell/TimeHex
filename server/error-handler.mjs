import { send, setResponseHeader, setResponseHeaders, setResponseStatus } from "h3";
import nuxtErrorHandler from "#timehex-nuxt-error-handler";
import { logServerError } from "../shared/server/errorLog";

/** @type {import("nitropack/types").NitroErrorHandler} */
export default async function errorHandler(error, event, { defaultHandler }) {
	if (event.handled) return;
	if (error.unhandled || error.fatal || error.statusCode >= 500) {
		// H3 supplies the registered route template, with no request values.
		const route = event.context.matchedRoute?.path ?? "(unmatched route)";
		const method = /^(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS|CONNECT|TRACE)$/.test(event.method)
			? event.method
			: "OTHER";
		logServerError(`HTTP request failed (${method} ${route})`, error, event);
		setResponseHeader(event, "x-request-id", event.context.timehexRequestId);
	}

	// Nuxt still renders the response (including its HTML error page). Turn
	// off Nitro's raw URL and error dump while generating that response.
	try {
		await nuxtErrorHandler(error, event, {
			defaultHandler: (error, event, options) => defaultHandler(error, event, { ...options, silent: true }),
		});
		if (event.handled) return;

		// Nuxt delegates JSON responses to Nitro. Render those here with the
		// same status and body so Nitro's next handler never receives the error.
		const { status, statusText, headers, body } = await defaultHandler(error, event, { silent: true });
		setResponseHeaders(event, headers);
		setResponseStatus(event, status, statusText);
		return await send(event, JSON.stringify(body, null, 2));
	} catch (renderError) {
		logServerError("HTTP error renderer failed", renderError, event);
	}

	// A failed renderer must not fall through to Nitro's raw logging handler.
	if (!event.handled) {
		setResponseHeader(event, "x-request-id", event.context.timehexRequestId);
		setResponseStatus(event, 500, "Server Error");
		setResponseHeader(event, "cache-control", "no-store");
		await send(event, JSON.stringify({
			error: true,
			statusCode: 500,
			statusMessage: "Server Error",
			message: "Server Error",
		}), "application/json");
	}
}
