import { db } from "#shared/db/index";
import { timeZones } from "#shared/db/schema";

export default defineEventHandler(async (_event) => {
	return await db.select().from(timeZones);
});
