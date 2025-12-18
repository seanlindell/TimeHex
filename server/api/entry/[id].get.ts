import authorizeRequest from "~/utils/authorizeRequest";
import { db } from "#shared/db/index";
import { timeEntries } from "#shared/db/schema";
import { eq, and } from "drizzle-orm";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const params = event.context?.params;

	if (params == undefined || params["id"] == undefined) {
		return {
			statusCode: 400,
			body: JSON.stringify({ message: "Invalid entry ID" }),
		};
	}

	const entry = await db
		.select()
		.from(timeEntries)
		.where(
			and(
				eq(timeEntries.id, Number(params.id)),
				eq(timeEntries.user_id, user.id),
			),
		);

	return entry[0];
});
