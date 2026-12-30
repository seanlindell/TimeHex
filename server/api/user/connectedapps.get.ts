import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	return await resolve(event, "oauthService").getConnectedApps(user.id);
});
