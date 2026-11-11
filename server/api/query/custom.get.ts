import authorizeRequest from "~/utils/authorizeRequest";
import type { EntrySearchInput } from "~/utils/server/services/interfaces/IEntryService";
import { entryMatchRules, type EntryMatchRule } from "~~/shared/types/entryMatchRule";

defineRouteMeta({
	openAPI: {
		tags: [
			"Query",
		],
		summary: "Search entries by date range, duration, bucket, description, and tags",
		description: "Pass `bucketIds` and `tagIds` as repeated query params (e.g. `?bucketIds=1&bucketIds=2`).",
		parameters: [
			{
				name: "start",
				in: "query",
				required: true,
				description: "Unix timestamp (seconds)",
				schema: {
					type: "integer",
				},
			},
			{
				name: "end",
				in: "query",
				required: true,
				description: "Unix timestamp (seconds)",
				schema: {
					type: "integer",
				},
			},
			{
				name: "minDuration",
				in: "query",
				required: true,
				description: "Seconds",
				schema: {
					type: "integer",
				},
			},
			{
				name: "maxDuration",
				in: "query",
				required: true,
				description: "Seconds",
				schema: {
					type: "integer",
				},
			},
			{
				name: "bucketIds",
				in: "query",
				description: "Repeatable; omit for any bucket",
				style: "form",
				explode: true,
				schema: {
					type: "array",
					items: {
						type: "integer",
					},
				},
			},
			{
				name: "tagIds",
				in: "query",
				description: "Repeatable; omit for any tag",
				style: "form",
				explode: true,
				schema: {
					type: "array",
					items: {
						type: "integer",
					},
				},
			},
			{
				name: "matchRule",
				in: "query",
				description: "How bucketIds and tagIds combine; an empty list drops its side. Default \"bucket_or_all_tags\"",
				schema: {
					type: "string",
					enum: [
						"bucket_or_all_tags",
						"bucket_or_any_tags",
						"bucket_and_all_tags",
						"bucket_and_any_tags",
					],
				},
			},
			{
				name: "description",
				in: "query",
				description: "Substring match",
				schema: {
					type: "string",
				},
			},
		],
		responses: {
			200: {
				description: "OK",
				content: {
					"application/json": {
						schema: {
							type: "object",
							properties: {
								Query: {
									type: "array",
									items: {
										$ref: "#/components/schemas/EntryView",
									},
									description: "Same shape as the Entries endpoints",
								},
								EntryCount: {
									type: "integer",
								},
								TotalDuration: {
									type: "integer",
									description: "Seconds",
								},
								FormattedDuration: {
									type: "string",
								},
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
  let { minDuration, maxDuration, bucketIds, description, tagIds } = getQuery(event);
  const { start, end, matchRule } = getQuery(event);

  const startTime = Math.floor(start as number);
  const endTime = Math.floor(end as number);

  minDuration = Math.floor(minDuration as number);
  maxDuration = Math.floor(maxDuration as number);

  if (!Array.isArray(bucketIds)) {
    if (bucketIds == null) {
      bucketIds = [];
    }
    else {
      bucketIds = [bucketIds];
    }
  }

  if (!Array.isArray(tagIds)) {
    if (tagIds == null) {
      tagIds = [];
    }
    else {
      tagIds = [tagIds];
    }
  }

  if (!description) {
    description = null;
  }
  else {
    description = description as string;
  }

  const rule: EntryMatchRule = entryMatchRules.includes(matchRule as EntryMatchRule)
    ? matchRule as EntryMatchRule
    : "bucket_or_all_tags";

  const filters: EntrySearchInput = {
    startTime: startTime,
    endTime: endTime,
    minDuration: minDuration as number,
    maxDuration: maxDuration as number,
    bucketIds: bucketIds.map(Number),
    description: (description as string | null) || null,
    tagIds: tagIds.map(Number),
    matchRule: rule,
  };

  const entryService = event.context.container.resolve("entryService");

  return await entryService.searchEntries(user.id, filters);
});
