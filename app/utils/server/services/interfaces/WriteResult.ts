/**
 * The outcome of a write that can be refused for a reason worth telling the
 * caller: `error` is user-facing copy (a validation message, a missing row),
 * and endpoints hand it straight to `ActionResult.Message`.
 */
export type WriteResult = {
  success: boolean;
  error: string | null;
};
