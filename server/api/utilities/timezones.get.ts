import { db } from "~/db/index";
import { timeZones } from "~/db/schema";

export default defineEventHandler(async (event) => {
  return await db.select().from(timeZones);
})
