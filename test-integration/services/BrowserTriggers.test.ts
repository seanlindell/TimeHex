import { describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import { browserTriggers } from "~~/shared/db/schema";
import { MAX_SYNCED_TRIGGERS } from "~~/shared/triggers/definition";
import { s256Challenge } from "~~/app/utils/server/services/ClientAuthorizationService";
import { countRows, query } from "../helpers/database";
import { resolve } from "../helpers/container";
import { createBrowserTrigger, createUser, triggerDefinition } from "../helpers/factories";

/**
 * Synced browser triggers and the extension's sign-in code, against the real
 * tables: what the JSONB column hands back, the per-account unique id, and
 * the per-account lock the service takes so concurrent saves from several
 * browsers cannot exceed the limit or create one trigger twice.
 */

describe("BrowserTriggerService", () => {
	const service = resolve("browserTriggerService");

	it("round-trips a rule through the JSONB column", async () => {
		const user = await createUser();
		const definition = {
			...triggerDefinition(4),
			conditions: {
				type: "group",
				match: "any",
				conditions: [
					{ type: "timeOfDay", from: "22:00", to: "06:00" },
					{ type: "group", match: "none", conditions: [{ type: "goalStatus", scope: "every", status: "complete" }] },
				],
			},
		};

		const created = await service.createTrigger(user.id, { name: "Late YouTube", definition });
		expect(created.Success).toBe(true);

		const [trigger] = await service.getTriggers(user.id);
		expect(trigger).toEqual(created.Trigger);
		expect(trigger!.Definition.conditions.conditions[1]).toEqual({
			type: "group",
			match: "none",
			conditions: [{ type: "goalStatus", scope: "every", goalId: null, status: "complete" }],
		});
	});

	it("lets two accounts use the same id without seeing each other's trigger", async () => {
		const owner = await createUser();
		const other = await createUser();
		const uuid = crypto.randomUUID();

		expect((await service.createTrigger(owner.id, { id: uuid, name: "Mine", definition: triggerDefinition() })).Success).toBe(true);
		expect((await service.createTrigger(other.id, { id: uuid, name: "Theirs", definition: triggerDefinition() })).Success).toBe(true);

		expect(await service.editTrigger(other.id, { id: uuid, name: "Renamed" })).toMatchObject({ Success: true });
		expect(await service.deleteTrigger(other.id, uuid)).toMatchObject({ Success: true });

		const [mine] = await service.getTriggers(owner.id);
		expect(mine).toMatchObject({ Id: uuid, Name: "Mine" });
		expect(await service.getTriggers(other.id)).toEqual([]);
	});

	it("does not touch another account's trigger by id", async () => {
		const owner = await createUser();
		const intruder = await createUser();
		const uuid = await createBrowserTrigger(owner.id, { name: "Mine" });
		await createBrowserTrigger(intruder.id);

		expect(await service.editTrigger(intruder.id, { id: uuid, name: "Taken" })).toMatchObject({ Refusal: "not_found" });
		expect(await service.deleteTrigger(intruder.id, uuid)).toMatchObject({ Success: false });
		expect(await service.reorderTriggers(intruder.id, [uuid])).toMatchObject({ Success: false });

		expect(await service.getTriggers(owner.id)).toEqual([expect.objectContaining({ Id: uuid, Name: "Mine" })]);
	});

	it("saves one trigger when the same create arrives twice at once", async () => {
		const user = await createUser();
		const input = { id: crypto.randomUUID(), name: "YouTube", definition: triggerDefinition() };

		const results = await Promise.all([service.createTrigger(user.id, input), service.createTrigger(user.id, input)]);

		expect(results.map((result) => result.Success)).toEqual([true, true]);
		expect(results[0]!.Trigger).toEqual(results[1]!.Trigger);
		expect(await countRows(sql`SELECT COUNT(*) AS count FROM browser_triggers WHERE user_id = ${user.id}`)).toBe(1);
	});

	it("holds the limit when the last slots are raced for", async () => {
		const user = await createUser();
		const now = Date.now();
		await getDb().insert(browserTriggers).values(Array.from({ length: MAX_SYNCED_TRIGGERS - 1 }, (_, position) => ({
			user_id: user.id,
			uuid: crypto.randomUUID(),
			name: `Trigger ${position}`,
			position,
			definition: triggerDefinition(),
			created_at: now,
			updated_at: now,
		})));

		const results = await Promise.all(Array.from({ length: 3 }, (_, index) =>
			service.createTrigger(user.id, { name: `Late ${index}`, definition: triggerDefinition() })));

		expect(results.filter((result) => result.Success)).toHaveLength(1);
		expect(results.filter((result) => result.Refusal === "limit")).toHaveLength(2);
		expect(await countRows(sql`SELECT COUNT(*) AS count FROM browser_triggers WHERE user_id = ${user.id}`)).toBe(MAX_SYNCED_TRIGGERS);
		// Every position is distinct, because the last one was read under the lock.
		const positions = await query<{ count: string }>(sql`
			SELECT COUNT(DISTINCT position) AS count FROM browser_triggers WHERE user_id = ${user.id}`);
		expect(Number(positions[0]!.count)).toBe(MAX_SYNCED_TRIGGERS);
	});

	it("lets only one of two edits made against the same version through", async () => {
		const user = await createUser();
		const created = await service.createTrigger(user.id, { name: "YouTube", definition: triggerDefinition() });
		const version = created.Trigger!.UpdatedAt;

		const results = await Promise.all([
			service.editTrigger(user.id, { id: created.Trigger!.Id, name: "From Firefox", expectedUpdatedAt: version }),
			service.editTrigger(user.id, { id: created.Trigger!.Id, name: "From Safari", expectedUpdatedAt: version }),
		]);

		expect(results.filter((result) => result.Success)).toHaveLength(1);
		const refused = results.find((result) => !result.Success)!;
		expect(refused.Refusal).toBe("conflict");
		// The refusal carries what won, so the client can show it.
		expect(refused.Trigger!.Name).toBe(results.find((result) => result.Success)!.Trigger!.Name);
	});

	it("reorders every trigger at once", async () => {
		const user = await createUser();
		const first = await createBrowserTrigger(user.id, { position: 0 });
		const second = await createBrowserTrigger(user.id, { position: 1 });
		const third = await createBrowserTrigger(user.id, { position: 2 });

		expect(await service.reorderTriggers(user.id, [third, first, second])).toMatchObject({ Success: true });

		expect((await service.getTriggers(user.id)).map((trigger) => trigger.Id)).toEqual([third, first, second]);
	});
});

describe("ClientAuthorizationService", () => {
	const service = resolve("clientAuthorizationService");
	const verifier = () => crypto.randomUUID() + crypto.randomUUID();

	it("trades an approved code for a working key named after the client", async () => {
		const user = await createUser();
		const codeVerifier = verifier();

		const approval = await service.authorizeClient(user.id, 0, s256Challenge(codeVerifier), "Safari on iPhone");
		const code = approval.Authorization!.Code;
		// Stored as a digest, never as the code itself.
		expect(await countRows(sql`SELECT COUNT(*) AS count FROM client_authorization_codes WHERE code = ${code}`)).toBe(0);

		const exchange = await service.exchangeCode(code, codeVerifier);

		expect(exchange.Success).toBe(true);
		const auth = await resolve("apiKeyService").authenticateApiKey(exchange.Key!.Key);
		expect(auth).toMatchObject({ id: user.id, permission: "edit" });
		const keys = await query<{ name: string }>(sql`SELECT name FROM api_keys WHERE user_id = ${user.id}`);
		expect(keys).toEqual([{ name: "Safari on iPhone" }]);
		expect(await countRows(sql`SELECT COUNT(*) AS count FROM client_authorization_codes WHERE user_id = ${user.id}`)).toBe(0);
	});

	it("hands out one key when a code is exchanged twice at once", async () => {
		const user = await createUser();
		const codeVerifier = verifier();
		const { Authorization } = await service.authorizeClient(user.id, 0, s256Challenge(codeVerifier), "Chrome");

		const results = await Promise.all([
			service.exchangeCode(Authorization!.Code, codeVerifier),
			service.exchangeCode(Authorization!.Code, codeVerifier),
		]);

		expect(results.filter((result) => result.Success)).toHaveLength(1);
		expect(await countRows(sql`SELECT COUNT(*) AS count FROM api_keys WHERE user_id = ${user.id}`)).toBe(1);
	});

	it("refuses a code approved before the account's sign-ins were ended", async () => {
		const user = await createUser();
		const codeVerifier = verifier();
		const { Authorization } = await service.authorizeClient(user.id, 0, s256Challenge(codeVerifier), "Chrome");

		// What a password reset or change does (#287).
		await query(sql`UPDATE users SET session_version = session_version + 1 WHERE id = ${user.id}`);

		expect((await service.exchangeCode(Authorization!.Code, codeVerifier)).Success).toBe(false);
		expect(await countRows(sql`SELECT COUNT(*) AS count FROM api_keys WHERE user_id = ${user.id}`)).toBe(0);
	});

	it("sweeps expired codes when it stores a new one", async () => {
		const user = await createUser();
		await resolve("clientAuthorizationCodeRepository").insertCode({
			user_id: user.id,
			code: "expired-code",
			code_challenge: s256Challenge(verifier()),
			client_name: "Old",
			session_version: 0,
			expires_at: Date.now() - 1,
		});

		await service.authorizeClient(user.id, 0, s256Challenge(verifier()), "New");

		const names = await query<{ client_name: string }>(sql`
			SELECT client_name FROM client_authorization_codes WHERE user_id = ${user.id}`);
		expect(names.map((row) => row.client_name)).toEqual(["New"]);
	});
});
