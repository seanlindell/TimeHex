import type { WhatNextView } from "~~/shared/types/view/WhatNextView";

export interface ISuggestionService {
  /**
   * "What next?": for the account's current day and the current moment,
   * simulates spending `minutes` more in each active bucket, starting now,
   * and ranks the buckets by the change in today's percentage.
   *
   * The simulation is the real day calculation (`dayPercentageMath`) run on
   * today's entries plus one hypothetical entry: entries count towards the day
   * they end in, the running timer counts as an entry ending now (switching
   * banks it there, and keeping it going ends it later today), and the window
   * stops at midnight, because an entry running past it would count towards
   * tomorrow. Goals, ranges, overrides and weights are the ones today's
   * percentage uses.
   */
  getWhatNext(userId: number, minutes: number): Promise<WhatNextView>;
}
