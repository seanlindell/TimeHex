import { timeZones } from "#shared/db/schema";
import { db } from "#shared/db/index";

const jsTimeZones = Intl.supportedValuesOf("timeZone");

for (const timeZone of jsTimeZones) {
	await db.insert(timeZones).values({
		name: timeZone,
	});
}
