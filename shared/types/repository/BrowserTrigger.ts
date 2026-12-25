import type { TriggerDefinition } from "~~/shared/triggers/definition";

export type BrowserTrigger = {
    id: number;
    user_id: number;
    uuid: string;
    name: string;
    enabled: boolean;
    position: number;
    definition: TriggerDefinition;
    created_at: number;
    updated_at: number;
};
