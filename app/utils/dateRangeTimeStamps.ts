import type { DateTime } from "luxon";

export default function (
	startDate: DateTime,
	endDate: DateTime,
	timezone: string,
) {
	const startDateTime = startDate.setZone(timezone);
	const endDateTime = endDate.setZone(timezone);

	const start = startDateTime.startOf("day").toSeconds();
	const end = endDateTime.endOf("day").toSeconds();

	return {
		rangeStart: start,
		rangeEnd: end,
	};
}
