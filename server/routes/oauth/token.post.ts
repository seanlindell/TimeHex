// The token endpoint (RFC 6749 §3.2): trades an approval's code, or a refresh
// token, for new tokens. The body is form-encoded, as the standard has it; the
// rule that refuses forms guards `/api` against forged browser requests, and
// here the code or token in the body is the whole credential.
export default defineEventHandler(async (event) => {
	setResponseHeader(event, "Cache-Control", "no-store");
	const limit = await resolve(event, "rateLimitService").consume("oauthTokenIp", getClientIp(event));
	if (!limit.Allowed) {
		setResponseStatus(event, 429);
		setResponseHeader(event, "Retry-After", limit.RetryAfterSeconds);
		return { error: "temporarily_unavailable", error_description: "Too many requests. Try again later" };
	}

	const form = Object.fromEntries(new URLSearchParams(await readRawBody(event) ?? ""));
	const result = await resolve(event, "oauthService").issueTokens(form, getOAuthUrls(event));
	if (result.Error != null) setResponseStatus(event, 400);
	return result.Tokens ?? result.Error;
});
