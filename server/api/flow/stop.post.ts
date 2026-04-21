import { db } from "#shared/db/index";
import { entryTags, flowTags, timeEntries, timeFlows } from "#shared/db/schema";
import { eq } from "drizzle-orm/expressions";
import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);

	const currentFlow = await db
		.select()
		.from(timeFlows)
		.where(eq(timeFlows.user_id, user.id));

	if (currentFlow.length === 0) {
		return {
			statusCode: 404,
			body: JSON.stringify({ message: "No flows found" }),
		};
	}

	const currentFlowTags = await db
		.select()
		.from(flowTags)
		.where(eq(flowTags.flow_id, currentFlow[0]!.id));

	const timeEntry = await db.insert(timeEntries).values({
		user_id: user.id,
		time_bucket_id: currentFlow[0]!.time_bucket_id,
		description: currentFlow[0]!.description,
		start_time: currentFlow[0]!.start_time,
		end_time: Math.floor(Date.now() / 1000),
	})
	.returning({ id: timeEntries.id });

	if (currentFlowTags.length > 0) {
		await db.insert(entryTags).values(
			currentFlowTags.map((tag) => ({
				entry_id: timeEntry[0]!.id,
				tag_id: tag.tag_id,
			})),
		);
	}

	await db.delete(flowTags).where(eq(flowTags.flow_id, currentFlow[0]!.id));
	await db.delete(timeFlows).where(eq(timeFlows.user_id, user.id));

	return {
		statusCode: 200,
		body: JSON.stringify({ message: `Stop flow success` }),
	};
});
