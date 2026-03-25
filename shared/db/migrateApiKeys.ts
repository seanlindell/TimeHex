import { db } from "./index";
import { users, apiKeys } from "./schema";
import { isNotNull } from "drizzle-orm";

const usersWithKeys = await db
	.select({ id: users.id, api_key: users.api_key })
	.from(users)
	.where(isNotNull(users.api_key));

for (const user of usersWithKeys) {
	await db.insert(apiKeys).values({
		user_id: user.id,
		key: user.api_key!,
		name: "Migrated Key",
		permission: "edit",
		created_at: Date.now(),
	});
}

console.log(`Migrated ${usersWithKeys.length} API key(s).`);
