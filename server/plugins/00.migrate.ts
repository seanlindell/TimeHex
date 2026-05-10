import { migrate } from "drizzle-orm/node-postgres/migrator";
import { db } from "#shared/db/index";

export default defineNitroPlugin(async () => {
	await migrate(db, { migrationsFolder: "./drizzle" });
});
