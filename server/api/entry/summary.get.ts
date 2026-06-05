import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);

	const query = getQuery(event);

	const startTime = query.startTime?.valueOf() as number;
	const endTime = query.endTime?.valueOf() as number;
	const minimumDuration = query.minimumDuration?.valueOf() as number;
	const date = query.date?.valueOf() as string;

	const entryService = event.context.container.resolve("entryService");

	return await entryService.getSummaryEntries(user.id, { startTime, endTime, minimumDuration, date });
});
