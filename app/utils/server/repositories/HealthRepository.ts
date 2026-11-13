import { sql } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import type { IHealthRepository } from "./interfaces/IHealthRepository";

/**
 * The health route's one query. Whether the migrations have run is LS
 * Layerbase's readiness state (`isMigrated()`), which the route's probe reads
 * itself.
 */
export class HealthRepository implements IHealthRepository {

    async ping(): Promise<void> {
        await getDb().execute(sql`SELECT 1`);
    }
}
