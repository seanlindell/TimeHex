import type { BrowserTriggerView } from "~~/shared/types/view/BrowserTriggerView";

/** A create as posted: every field is checked, so each is `unknown`. */
export type CreateBrowserTriggerInput = {
    /** A UUID the client chose; the server picks one when it is omitted. */
    id?: unknown;
    name: unknown;
    enabled?: unknown;
    definition: unknown;
};

/** An edit as posted. Omitted fields keep their stored value. */
export type EditBrowserTriggerInput = {
    id: unknown;
    name?: unknown;
    enabled?: unknown;
    definition?: unknown;
    /** The `UpdatedAt` the client last read; refused as a conflict when the trigger has changed since. */
    expectedUpdatedAt?: unknown;
};

/**
 * Why a save was refused. `invalid`: the request or the rule is malformed
 * (`Message` says how, in words for the person editing it). `limit`: the
 * account already keeps `MAX_SYNCED_TRIGGERS`. `exists`: a different trigger
 * already has that id. `not_found`: no trigger has that id. `conflict`: it was
 * edited since `expectedUpdatedAt`.
 */
export type BrowserTriggerRefusal = "invalid" | "limit" | "exists" | "not_found" | "conflict";

/**
 * The `ResponseObject` of a create or edit. On success `Trigger` is the saved
 * trigger. On `exists` and `conflict` it is the stored one, so the client can
 * show what it would overwrite; otherwise null.
 */
export type BrowserTriggerSaveView = {
    Trigger: BrowserTriggerView | null;
    Refusal: BrowserTriggerRefusal | null;
};

export type BrowserTriggerSaveResult = BrowserTriggerSaveView & {
    Success: boolean;
    Message: string;
};

export type BrowserTriggerActionResult = {
    Success: boolean;
    Message: string;
};

export interface IBrowserTriggerService {
    getTriggers(userId: number): Promise<BrowserTriggerView[]>;

    createTrigger(userId: number, input: CreateBrowserTriggerInput): Promise<BrowserTriggerSaveResult>;

    editTrigger(userId: number, input: EditBrowserTriggerInput): Promise<BrowserTriggerSaveResult>;

    deleteTrigger(userId: number, id: unknown): Promise<BrowserTriggerActionResult>;

    /** `ids` must name every one of the account's triggers exactly once, in the new order. */
    reorderTriggers(userId: number, ids: unknown): Promise<BrowserTriggerActionResult>;
}
