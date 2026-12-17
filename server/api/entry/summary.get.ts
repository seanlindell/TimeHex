import authorizeRequest from "~/utils/authorizeRequest";
import { parseIsoDateParam, parseSafeIntegerParam } from "~~/shared/utils/inputValidation";

defineRouteMeta({
	openAPI: {
		tags: [
			"Entries",
		],
		summary: "Get entries for a time range",
		description: "Priority: `startTime`/`endTime` → `date` → current day. Invalid parameter values return an empty list. Returns completed entries only — the running flow is never included, even when the range covers today. Use `/api/flow/current` for that. Every `Id` is an entry id, safe to pass to the entry edit/split/delete endpoints.",
		parameters: [
			{
				name: "date",
				in: "query",
				description: "ISO date yyyy-MM-dd; used when startTime/endTime are omitted",
				schema: {
					type: "string",
					format: "date",
				},
			},
			{
				name: "startTime",
				in: "query",
				description: "Unix timestamp (seconds)",
				schema: {
					type: "integer",
				},
			},
			{
				name: "endTime",
				in: "query",
				description: "Unix timestamp (seconds)",
				schema: {
					type: "integer",
				},
			},
			{
				name: "minimumDuration",
				in: "query",
				description: "Omit entries shorter than this (seconds)",
				schema: {
					type: "integer",
				},
			},
			{
				name: "overlapping",
				in: "query",
				description: "true: every entry that overlaps the range, including one that started before it or ends after it. Otherwise the entries the range owns under your Entry Day Ownership setting, as the day views list them: `end_time` lists those ending in the range, `start_time` those starting in it, and `split_time` every entry overlapping it, with `OwnedStartTime`/`OwnedEndTime` clamped to the range. `StartTime`/`EndTime` are always the stored times.",
				schema: {
					type: "boolean",
				},
			},
		],
		responses: {
			200: {
				description: "OK",
				content: {
					"application/json": {
						schema: {
							type: "array",
							items: {
								$ref: "#/components/schemas/EntryView",
							},
						},
					},
				},
			},
		},
	},
});

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);

	const query = getQuery(event);

	let date: string | undefined;
	if (query.date !== undefined) {
		const parsedDate = parseIsoDateParam(query.date);
		if (parsedDate == null) return [];
		date = parsedDate;
	}

	let startTime: number | undefined;
	let endTime: number | undefined;
	if (query.startTime !== undefined || query.endTime !== undefined) {
		const parsedStart = parseSafeIntegerParam(query.startTime);
		const parsedEnd = parseSafeIntegerParam(query.endTime);
		if (parsedStart == null || parsedEnd == null) return [];
		startTime = parsedStart;
		endTime = parsedEnd;
	}

	let minimumDuration: number | undefined;
	if (query.minimumDuration !== undefined) {
		const parsedMin = parseSafeIntegerParam(query.minimumDuration);
		if (parsedMin == null || parsedMin < 0) return [];
		minimumDuration = parsedMin;
	}

	const overlapping = query.overlapping === "true";

	const entryService = resolve(event, "entryService");

	return await entryService.getSummaryEntries(user.id, { startTime, endTime, minimumDuration, date, overlapping });
});
