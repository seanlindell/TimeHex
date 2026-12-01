import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
	await authorizeRequest(event);
	setResponseHeader(event, "Cache-Control", "no-store");
	return { Now: Math.floor(Date.now() / 1000) };
});
