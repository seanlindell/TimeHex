import authorizeRequest from "~/utils/authorizeRequest";
import type { EntrySearchInput } from "~/utils/server/services/interfaces/IEntryService";
import { entryMatchRules, type EntryMatchRule } from "~~/shared/types/entryMatchRule";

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
