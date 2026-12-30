import { readJsonObject } from "~~/server/utils/readJsonObject";

// Dynamic client registration (RFC 7591). Open to anyone, as the clients
// expect: what a registration gives is an entry in the approving page's
// sentence, and nothing happens until a signed-in person approves it.
export default defineEventHandler(async (event) => {
	const limit = await resolve(event, "rateLimitService").consume("oauthRegisterIp", getClientIp(event));
	if (!limit.Allowed) {
		setResponseStatus(event, 429);
		setResponseHeader(event, "Retry-After", limit.RetryAfterSeconds);
		return { error: "temporarily_unavailable", error_description: "Too many registrations. Try again later" };
	}

	const result = await resolve(event, "oauthService").registerClient(await readJsonObject(event));
	setResponseStatus(event, result.Error == null ? 201 : 400);
	return result.Client ?? result.Error;
});
