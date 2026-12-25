import type { BrowserTrigger } from "~~/shared/types/repository/BrowserTrigger";

/** The fields an edit may change; `updated_at` is always set. */
export type BrowserTriggerUpdate = Partial<Pick<BrowserTrigger, "name" | "enabled" | "definition">> & {
    updated_at: number;
};

export interface IBrowserTriggerRepository {

    /** Serializes writes to one account's triggers until the transaction ends. */
    lockUserTriggers(userId: number): Promise<void>;

    /** In display order: `position`, then creation. */
    getTriggersByUserId(userId: number): Promise<BrowserTrigger[]>;

    getTrigger(userId: number, uuid: string): Promise<BrowserTrigger | null>;

    countTriggersByUserId(userId: number): Promise<number>;

    /** The highest position in use, or null when the account has none. */
    getMaxPosition(userId: number): Promise<number | null>;

    insertTrigger(trigger: Omit<BrowserTrigger, "id">): Promise<BrowserTrigger>;

    /** Null when the account has no trigger with that id. */
    updateTrigger(userId: number, uuid: string, update: BrowserTriggerUpdate): Promise<BrowserTrigger | null>;

    /** False when the account has no trigger with that id. */
    deleteTrigger(userId: number, uuid: string): Promise<boolean>;

    setPosition(userId: number, uuid: string, position: number): Promise<void>;

    deleteTriggersByUserId(userId: number): Promise<void>;
}
