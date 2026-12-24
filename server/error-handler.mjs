import { getRequestURL, send, setResponseHeader, setResponseHeaders, setResponseStatus } from "h3";
import { useRuntimeConfig } from "nitropack/runtime";
import nuxtErrorHandler from "#timehex-nuxt-error-handler";
import { logServerError } from "../shared/server/errorLog";

function runtimeBaseURL(event) {
	const raw = useRuntimeConfig(event)?.app?.baseURL;
	if (typeof raw !== "string" || raw.trim() === "") return "/";
	const withLeading = raw.startsWith("/") ? raw : `/${raw}`;
	return withLeading.endsWith("/") ? withLeading : `${withLeading}/`;
}

function buildNotFoundResponse(error, url) {
	return {
		status: 404,
		statusText: error.statusMessage || "Not Found",
		headers: {
			"content-type": "application/json",
			"x-content-type-options": "nosniff",
			"x-frame-options": "DENY",
			"referrer-policy": "no-referrer",
			"content-security-policy": "script-src 'none'; frame-ancestors 'none';",
		},
		body: {
			error: true,
			url: url.href,
			statusCode: 404,
			statusMessage: error.statusMessage || "Not Found",
			message: error.message || "Not Found",
			data: error.data,
		},
	};
}

// Nitro's default error handler reads `import.meta.baseURL` (baked at build
// time) when deciding whether a 404 should redirect to the base path. When an
// artifact built with one `NUXT_APP_BASE_URL` is started with a different
// runtime `NUXT_APP_BASE_URL` (PLAT-10), that emits redirects to the build-time
// prefix. Evaluate the redirect against the runtime `app.baseURL` instead.
function withRuntimeBaseUrlRedirect(defaultHandler) {
	return async (error, event, options) => {
		const statusCode = error?.status || error?.statusCode || 500;
		if (statusCode === 404) {
			const baseURL = runtimeBaseURL(event);
			const url = getRequestURL(event, { xForwardedHost: true, xForwardedProto: true });
			if (/^\/[^/]/.test(baseURL) && !url.pathname.startsWith(baseURL)) {
				const bareBase = baseURL.slice(0, -1);
				const redirectTo = url.pathname === bareBase
					? `${baseURL}${url.search}`
					: `${baseURL}${url.pathname.slice(1)}${url.search}`;
				return {
					status: 302,
					statusText: "Found",
					headers: { location: redirectTo },
					body: "Redirecting...",
				};
			}
			const result = await defaultHandler(error, event, options);
			// Suppress any stale build-time 302 emitted by Nitro's defaultHandler
			// when the request already matches the runtime baseURL (or root `/`).
			if (result?.status === 302) {
				setResponseStatus(event, 404, error.statusMessage || "Not Found");
				return buildNotFoundResponse(error, url);
			}
			return result;
		}
		return await defaultHandler(error, event, options);
	};
}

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

	const runtimeDefaultHandler = withRuntimeBaseUrlRedirect(defaultHandler);

	// Nuxt still renders the response (including its HTML error page). Turn
	// off Nitro's raw URL and error dump while generating that response.
	try {
		await nuxtErrorHandler(error, event, {
			defaultHandler: (err, ev, options) => runtimeDefaultHandler(err, ev, { ...options, silent: true }),
		});
		if (event.handled) return;

		// Nuxt delegates JSON responses to Nitro. Render those here with the
		// same status and body so Nitro's next handler never receives the error.
		const { status, statusText, headers, body } = await runtimeDefaultHandler(error, event, { silent: true });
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
