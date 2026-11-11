import { sql } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import { haveMigrationsBeenApplied } from "~~/shared/db/migrate";
import type { IHealthRepository } from "./interfaces/IHealthRepository";

export class HealthRepository implements IHealthRepository {

    async ping(): Promise<void> {
        await getDb().execute(sql`SELECT 1`);
    }

    haveMigrationsBeenApplied(): boolean {
        return haveMigrationsBeenApplied();
    }
}
