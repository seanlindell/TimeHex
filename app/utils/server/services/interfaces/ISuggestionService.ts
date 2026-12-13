import type { WhatNextView } from "~~/shared/types/view/WhatNextView";

export interface ISuggestionService {
  /**
   * "What next?": for the account's current day and the current moment,
   * simulates spending `minutes` more in each active bucket, starting now,
   * and ranks the buckets by the change in today's percentage.
   *
   * The simulation is the real day calculation (`dayPercentageMath`) run on
   * the entries today owns under the account's day ownership
   * (`entryOwnership.ts`), plus one hypothetical entry. The running timer
   * counts as the entry it would be if stopped now: switching stops it there
   * and starts a new entry, keeping it going makes it one longer entry. The
   * window stops at midnight, since only today is ranked. Goals, ranges,
   * overrides and weights are the ones today's percentage uses.
   */
  getWhatNext(userId: number, minutes: number): Promise<WhatNextView>;
}
