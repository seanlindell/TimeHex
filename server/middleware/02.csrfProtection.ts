import type { TLSSocket } from "node:tls";
import { checkCsrfRequest, normalizeRequestPath } from "../utils/requestSecurity";

// Refuses cross-site form posts and cross-origin browser mutations (login CSRF,
// SEC-10) before any route handler reads the body or spends a rate-limit token.
export default defineEventHandler((event) => {
	const config = useRuntimeConfig(event);
	const baseUrl = typeof config.app?.baseURL === "string" ? config.app.baseURL : "/";
	const normalizedPath = normalizeRequestPath(event.path, baseUrl);
	const req = event.node.req;

	const headerValue = (name: string): string | undefined => {
		const raw = req.headers[name];
		if (Array.isArray(raw)) return raw.join(", ");
		return typeof raw === "string" ? raw : undefined;
	};

	const result = checkCsrfRequest({
		method: event.method,
		normalizedPath,
		secFetchSite: headerValue("sec-fetch-site"),
		origin: headerValue("origin"),
		host: headerValue("host"),
		forwardedHost: headerValue("x-forwarded-host"),
		forwardedProto: headerValue("x-forwarded-proto"),
		isTls: Boolean((req.socket as TLSSocket | undefined)?.encrypted),
		contentType: headerValue("content-type"),
	});

	if (!result.ok) {
		throw createError({
			statusCode: result.statusCode,
			statusMessage: result.message,
			data: { code: result.code },
		});
	}
});
