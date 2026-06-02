import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);

	const entryService = event.context.container.resolve("entryService");

	return await entryService.getTodayEntries(user.id);
});
