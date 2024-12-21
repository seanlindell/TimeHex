import { timeZones } from "~/db/schema";
import { db } from "~/db/index";

const jsTimeZones = Intl.supportedValuesOf("timeZone");

for (const timeZone of jsTimeZones) {
	await db.insert(timeZones).values({
		name: timeZone,
	});
}
