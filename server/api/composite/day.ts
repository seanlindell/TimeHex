import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);

	const { date } = getQuery(event) as { date: string };

	if (date == undefined) {
		return null;
	}

	const compositeService = event.context.container.resolve("compositeService");

	return await compositeService.getDayComposite(user.id, date);
});
