import type { OAuthRequestCheck } from "~/utils/server/services/interfaces/IOAuthService";

// What `/oauth/authorize` shows: who is asking, and where the answer goes.
// Public, because the page says so before asking anyone to sign in.
export default defineEventHandler(async (event): Promise<OAuthRequestCheck> =>
	await resolve(event, "oauthService").checkRequest(getQuery(event), getOAuthUrls(event)));
