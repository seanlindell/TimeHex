import type { BrowserTriggerView } from "~~/shared/types/view/BrowserTriggerView";
import type { BrowserTrigger } from "~~/shared/types/repository/BrowserTrigger";
import type { IBrowserTriggerRepository } from "../repositories/interfaces/IBrowserTriggerRepository";
import type { ITransactionManager } from "../interfaces/ITransactionManager";
import type {
    BrowserTriggerActionResult,
    BrowserTriggerRefusal,
    BrowserTriggerSaveResult,
    CreateBrowserTriggerInput,
    EditBrowserTriggerInput,
    IBrowserTriggerService,
} from "./interfaces/IBrowserTriggerService";
import {
    MAX_SYNCED_TRIGGERS,
    normalizeTriggerDefinition,
    normalizeTriggerName,
    parseTriggerId,
    TriggerDefinitionError,
    type TriggerDefinition,
} from "~~/shared/triggers/definition";
import { parseSafeInteger } from "~~/shared/utils/inputValidation";

interface BrowserTriggerServiceDependencies {
    browserTriggerRepository: IBrowserTriggerRepository;
    transactionManager: ITransactionManager;
}

function refuse(refusal: BrowserTriggerRefusal, message: string, trigger: BrowserTriggerView | null = null): BrowserTriggerSaveResult {
    return { Success: false, Message: message, Trigger: trigger, Refusal: refusal };
}

/** A field that failed validation, with the reason in words for the person editing the trigger. */
class InvalidField extends Error {}

/**
 * The browser triggers an account keeps in sync. The rules are opaque to the
 * server beyond their shape: `normalizeTriggerDefinition` validates every
 * write, and the extension is what runs them. Bucket, tag and goal ids in a
 * rule are not checked against the account here, because the rule outlives
 * them anyway (a bucket can be deleted after the trigger names it); the flow
 * endpoints the extension calls check ownership when the rule acts.
 */
export class BrowserTriggerService implements IBrowserTriggerService {

    private browserTriggerRepository: IBrowserTriggerRepository;
    private transactionManager: ITransactionManager;

    constructor({ browserTriggerRepository, transactionManager }: BrowserTriggerServiceDependencies) {
        this.browserTriggerRepository = browserTriggerRepository;
        this.transactionManager = transactionManager;
    }

    private toView(row: BrowserTrigger): BrowserTriggerView | null {
        // Rows are validated on the way in, so this only drops one a later
        // release's rules no longer accept, rather than handing the extension
        // a rule it cannot run.
        let definition: TriggerDefinition;
        try {
            definition = normalizeTriggerDefinition(row.definition);
        } catch (error) {
            if (error instanceof TriggerDefinitionError) return null;
            throw error;
        }

        return {
            Id: row.uuid,
            Name: row.name,
            Enabled: row.enabled,
            Position: row.position,
            Definition: definition,
            CreatedAt: row.created_at,
            UpdatedAt: row.updated_at,
        };
    }

    async getTriggers(userId: number): Promise<BrowserTriggerView[]> {
        const rows = await this.browserTriggerRepository.getTriggersByUserId(userId);
        return rows.flatMap((row) => {
            const view = this.toView(row);
            return view == null ? [] : [view];
        });
    }

    private readName(value: unknown): string {
        try {
            return normalizeTriggerName(value);
        } catch (error) {
            if (error instanceof TriggerDefinitionError) throw new InvalidField(error.message);
            throw error;
        }
    }

    private readDefinition(value: unknown): TriggerDefinition {
        try {
            return normalizeTriggerDefinition(value);
        } catch (error) {
            if (error instanceof TriggerDefinitionError) throw new InvalidField(error.message);
            throw error;
        }
    }

    private readEnabled(value: unknown): boolean {
        if (typeof value !== "boolean") throw new InvalidField("enabled must be true or false.");
        return value;
    }

    async createTrigger(userId: number, input: CreateBrowserTriggerInput): Promise<BrowserTriggerSaveResult> {
        const uuid = input.id == null ? crypto.randomUUID() : parseTriggerId(input.id);
        if (uuid == null) return refuse("invalid", "id must be a UUID.");

        let name: string;
        let enabled: boolean;
        let definition: TriggerDefinition;
        try {
            name = this.readName(input.name);
            enabled = input.enabled == null ? true : this.readEnabled(input.enabled);
            definition = this.readDefinition(input.definition);
        } catch (error) {
            if (error instanceof InvalidField) return refuse("invalid", error.message);
            throw error;
        }

        return await this.transactionManager.run(async () => {
            await this.browserTriggerRepository.lockUserTriggers(userId);

            const existing = await this.browserTriggerRepository.getTrigger(userId, uuid);
            if (existing != null) {
                const view = this.toView(existing);
                // A retried create (the first answer was lost) arrives with the
                // same content and gets the same answer, so the client cannot
                // end up with two copies or a spurious refusal.
                const sameContent = existing.name === name
                    && existing.enabled === enabled
                    && JSON.stringify(view?.Definition) === JSON.stringify(definition);
                return sameContent && view != null
                    ? { Success: true, Message: "Trigger already saved", Trigger: view, Refusal: null }
                    : refuse("exists", "A different trigger already has this id.", view);
            }

            const count = await this.browserTriggerRepository.countTriggersByUserId(userId);
            if (count >= MAX_SYNCED_TRIGGERS) {
                return refuse("limit", `An account can sync at most ${MAX_SYNCED_TRIGGERS} triggers.`);
            }

            const maxPosition = await this.browserTriggerRepository.getMaxPosition(userId);
            const now = Date.now();
            const row = await this.browserTriggerRepository.insertTrigger({
                user_id: userId,
                uuid,
                name,
                enabled,
                position: (maxPosition ?? -1) + 1,
                definition,
                created_at: now,
                updated_at: now,
            });

            return { Success: true, Message: "Trigger saved", Trigger: this.toView(row), Refusal: null };
        });
    }

    async editTrigger(userId: number, input: EditBrowserTriggerInput): Promise<BrowserTriggerSaveResult> {
        const uuid = parseTriggerId(input.id);
        if (uuid == null) return refuse("invalid", "id must be a UUID.");

        const expectedUpdatedAt = input.expectedUpdatedAt == null ? null : parseSafeInteger(input.expectedUpdatedAt);
        if (input.expectedUpdatedAt != null && expectedUpdatedAt == null) {
            return refuse("invalid", "expectedUpdatedAt must be a whole number of milliseconds.");
        }

        const update: { name?: string; enabled?: boolean; definition?: TriggerDefinition } = {};
        try {
            if (input.name !== undefined) update.name = this.readName(input.name);
            if (input.enabled !== undefined) update.enabled = this.readEnabled(input.enabled);
            if (input.definition !== undefined) update.definition = this.readDefinition(input.definition);
        } catch (error) {
            if (error instanceof InvalidField) return refuse("invalid", error.message);
            throw error;
        }
        if (Object.keys(update).length === 0) return refuse("invalid", "Nothing to change: send name, enabled or definition.");

        return await this.transactionManager.run(async () => {
            await this.browserTriggerRepository.lockUserTriggers(userId);

            const current = await this.browserTriggerRepository.getTrigger(userId, uuid);
            if (current == null) return refuse("not_found", "No trigger has this id.");
            if (expectedUpdatedAt != null && expectedUpdatedAt !== current.updated_at) {
                return refuse("conflict", "This trigger was changed somewhere else since it was loaded.", this.toView(current));
            }

            // Always later than the stored time, even when two edits land in
            // one millisecond, so `UpdatedAt` tells every edit apart.
            const updatedAt = Math.max(Date.now(), current.updated_at + 1);
            const row = await this.browserTriggerRepository.updateTrigger(userId, uuid, { ...update, updated_at: updatedAt });
            if (row == null) return refuse("not_found", "No trigger has this id.");

            return { Success: true, Message: "Trigger saved", Trigger: this.toView(row), Refusal: null };
        });
    }

    async deleteTrigger(userId: number, id: unknown): Promise<BrowserTriggerActionResult> {
        const uuid = parseTriggerId(id);
        if (uuid == null) return { Success: false, Message: "id must be a UUID." };

        const deleted = await this.browserTriggerRepository.deleteTrigger(userId, uuid);
        return deleted
            ? { Success: true, Message: "Trigger deleted" }
            : { Success: false, Message: "No trigger has this id." };
    }

    async reorderTriggers(userId: number, ids: unknown): Promise<BrowserTriggerActionResult> {
        if (!Array.isArray(ids)) return { Success: false, Message: "ids must be a list." };

        const order = ids.map((id) => parseTriggerId(id));
        if (order.some((id) => id == null) || new Set(order).size !== order.length) {
            return { Success: false, Message: "ids must be UUIDs, each listed once." };
        }

        return await this.transactionManager.run(async () => {
            await this.browserTriggerRepository.lockUserTriggers(userId);

            const rows = await this.browserTriggerRepository.getTriggersByUserId(userId);
            const stored = new Set(rows.map((row) => row.uuid));
            if (stored.size !== order.length || order.some((id) => !stored.has(id!))) {
                return { Success: false, Message: "ids must list every synced trigger exactly once." };
            }

            for (const [position, uuid] of order.entries()) {
                await this.browserTriggerRepository.setPosition(userId, uuid!, position);
            }
            return { Success: true, Message: "Triggers reordered" };
        });
    }
}
