import authorizeRequest from "~/utils/authorizeRequest";

defineRouteMeta({
	openAPI: {
		tags: [
			"Entries",
		],
		summary: "Get entries for a time range",
		description: "Priority: `date` → `startTime`/`endTime` → current day. Returns completed entries only — the running flow is never included, even when the range covers today. Use `/api/flow/current` for that. Every `Id` is an entry id, safe to pass to the entry edit/split/delete endpoints.",
		parameters: [
			{
				name: "date",
				in: "query",
				description: "ISO date yyyy-MM-dd; takes priority over startTime/endTime",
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

	const startTime = query.startTime?.valueOf() as number;
	const endTime = query.endTime?.valueOf() as number;
	const minimumDuration = query.minimumDuration?.valueOf() as number;
	const date = query.date?.valueOf() as string;
	const overlapping = query.overlapping === "true";

	const entryService = resolve(event, "entryService");

	return await entryService.getSummaryEntries(user.id, { startTime, endTime, minimumDuration, date, overlapping });
});
