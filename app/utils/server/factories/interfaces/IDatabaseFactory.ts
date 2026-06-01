import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type * as schema from "~~/shared/db/schema";

export interface IDatabaseFactory {
  getDatabaseDriver(): NodePgDatabase<typeof schema>;
}