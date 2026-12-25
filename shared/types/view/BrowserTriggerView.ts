// Relative, not `~~`: the browser extension (`extension/`) imports this file by path.
import type { TriggerDefinition } from "../../triggers/definition";

/**
 * A browser trigger the account keeps in sync (`GET /api/trigger/all`). The
 * rule itself is `Definition`, documented in `shared/triggers/definition.ts`.
 */
export type BrowserTriggerView = {
    /** The UUID the creating client chose. */
    Id: string;
    Name: string;
    Enabled: boolean;
    /** Order the extension shows and runs triggers in, from 0. */
    Position: number;
    Definition: TriggerDefinition;
    /** Epoch ms. */
    CreatedAt: number;
    /** Epoch ms. Changes on every edit; pass it back as `expectedUpdatedAt` to detect an edit made elsewhere. */
    UpdatedAt: number;
};
