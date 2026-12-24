import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BrowserTriggerService } from "~~/app/utils/server/services/BrowserTriggerService";
import { mockBrowserTriggerRepository, mockTransactionManager } from "../helpers/mocks";
import type { IBrowserTriggerRepository } from "~~/app/utils/server/repositories/interfaces/IBrowserTriggerRepository";
import type { ITransactionManager } from "~~/app/utils/server/interfaces/ITransactionManager";
import type { BrowserTrigger } from "~~/shared/types/repository/BrowserTrigger";
import { MAX_SYNCED_TRIGGERS, normalizeTriggerDefinition, type TriggerDefinition } from "~~/shared/triggers/definition";

const USER = 7;
const ID = "6f1c2f9e-5a43-4c1e-9d3a-2b7c8e9f0a11";
const OTHER_ID = "0b6f6a43-1d0e-4c55-8f0e-4b7d0a3c2e19";
const NOW = 1_800_000_000_000;

const DEFINITION: TriggerDefinition = normalizeTriggerDefinition({
	version: 1,
	event: "open",
	match: { include: [{ kind: "domain", value: "youtube.com" }] },
	actions: [{ type: "startTimer", bucketId: 3 }],
});

function row(overrides: Partial<BrowserTrigger> = {}): BrowserTrigger {
	return {
		id: 1,
		user_id: USER,
		uuid: ID,
		name: "YouTube",
		enabled: true,
		position: 0,
		definition: DEFINITION,
		created_at: NOW - 1000,
		updated_at: NOW - 1000,
		...overrides,
	};
}

describe("BrowserTriggerService", () => {
	let repository: IBrowserTriggerRepository;
	let transactionManager: ITransactionManager;
	let service: BrowserTriggerService;

	beforeEach(() => {
		vi.useFakeTimers({ now: NOW });
		repository = mockBrowserTriggerRepository();
		transactionManager = mockTransactionManager();
		service = new BrowserTriggerService({ browserTriggerRepository: repository, transactionManager });
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	describe("getTriggers", () => {
		it("maps rows to views and drops a stored rule the current rules refuse", async () => {
			vi.mocked(repository.getTriggersByUserId).mockResolvedValue([
				row(),
				row({ id: 2, uuid: OTHER_ID, definition: { ...DEFINITION, event: "hover" } as unknown as TriggerDefinition }),
			]);

			const triggers = await service.getTriggers(USER);

			expect(triggers).toEqual([{
				Id: ID,
				Name: "YouTube",
				Enabled: true,
				Position: 0,
				Definition: DEFINITION,
				CreatedAt: NOW - 1000,
				UpdatedAt: NOW - 1000,
			}]);
			expect(repository.getTriggersByUserId).toHaveBeenCalledWith(USER);
		});
	});

	describe("createTrigger", () => {
		beforeEach(() => {
			vi.mocked(repository.getTrigger).mockResolvedValue(undefined);
			vi.mocked(repository.countTriggersByUserId).mockResolvedValue(2);
			vi.mocked(repository.getMaxPosition).mockResolvedValue(4);
			vi.mocked(repository.insertTrigger).mockImplementation(async (values) => ({ id: 9, ...values }));
		});

		it("stores a normalized rule at the end of the list, under the lock", async () => {
			const result = await service.createTrigger(USER, {
				id: ID.toUpperCase(),
				name: "  YouTube ",
				definition: { ...DEFINITION, match: { include: [{ kind: "domain", value: "https://YouTube.com/" }] } },
			});

			expect(result).toMatchObject({ Success: true, Refusal: null, Trigger: { Id: ID, Name: "YouTube", Position: 5, Enabled: true } });
			expect(repository.insertTrigger).toHaveBeenCalledWith({
				user_id: USER,
				uuid: ID,
				name: "YouTube",
				enabled: true,
				position: 5,
				definition: DEFINITION,
				created_at: NOW,
				updated_at: NOW,
			});
			expect(transactionManager.run).toHaveBeenCalledTimes(1);
			expect(vi.mocked(repository.lockUserTriggers).mock.invocationCallOrder[0])
				.toBeLessThan(vi.mocked(repository.getTrigger).mock.invocationCallOrder[0]!);
		});

		it("makes up an id when none is sent, and starts an empty list at zero", async () => {
			vi.mocked(repository.getMaxPosition).mockResolvedValue(null);

			const result = await service.createTrigger(USER, { name: "YouTube", enabled: false, definition: DEFINITION });

			expect(result.Success).toBe(true);
			const inserted = vi.mocked(repository.insertTrigger).mock.calls[0]![0];
			expect(inserted.uuid).toMatch(/^[0-9a-f-]{36}$/);
			expect(inserted.position).toBe(0);
			expect(inserted.enabled).toBe(false);
		});

		it.each([
			["a malformed id", { id: "7", name: "YouTube", definition: DEFINITION }, "UUID"],
			["an empty name", { id: ID, name: " ", definition: DEFINITION }, "name"],
			["a non-boolean enabled", { id: ID, name: "YouTube", enabled: "yes", definition: DEFINITION }, "enabled"],
			["an invalid rule", { id: ID, name: "YouTube", definition: { ...DEFINITION, actions: [] } }, "action"],
		])("refuses %s without touching the database", async (_, input, message) => {
			const result = await service.createTrigger(USER, input);

			expect(result).toMatchObject({ Success: false, Refusal: "invalid", Trigger: null });
			expect(result.Message.toLowerCase()).toContain(message.toLowerCase());
			expect(transactionManager.run).not.toHaveBeenCalled();
		});

		it("answers a retried create with the trigger it already saved", async () => {
			vi.mocked(repository.getTrigger).mockResolvedValue(row());

			const result = await service.createTrigger(USER, { id: ID, name: "YouTube", definition: DEFINITION });

			expect(result).toMatchObject({ Success: true, Refusal: null, Trigger: { Id: ID, CreatedAt: NOW - 1000 } });
			expect(repository.insertTrigger).not.toHaveBeenCalled();
		});

		it("refuses an id another trigger already has, returning that trigger", async () => {
			vi.mocked(repository.getTrigger).mockResolvedValue(row({ name: "Something else" }));

			const result = await service.createTrigger(USER, { id: ID, name: "YouTube", definition: DEFINITION });

			expect(result).toMatchObject({ Success: false, Refusal: "exists", Trigger: { Id: ID, Name: "Something else" } });
			expect(repository.insertTrigger).not.toHaveBeenCalled();
		});

		it("refuses past the sync limit", async () => {
			vi.mocked(repository.countTriggersByUserId).mockResolvedValue(MAX_SYNCED_TRIGGERS);

			const result = await service.createTrigger(USER, { id: ID, name: "YouTube", definition: DEFINITION });

			expect(result).toMatchObject({ Success: false, Refusal: "limit" });
			expect(repository.insertTrigger).not.toHaveBeenCalled();
		});
	});

	describe("editTrigger", () => {
		beforeEach(() => {
			vi.mocked(repository.getTrigger).mockResolvedValue(row());
			vi.mocked(repository.updateTrigger).mockImplementation(async (_userId, _uuid, update) => row(update));
		});

		it("changes only the fields sent and moves updated_at forward", async () => {
			const result = await service.editTrigger(USER, { id: ID, enabled: false });

			expect(result).toMatchObject({ Success: true, Trigger: { Enabled: false, UpdatedAt: NOW } });
			expect(repository.updateTrigger).toHaveBeenCalledWith(USER, ID, { enabled: false, updated_at: NOW });
		});

		it("keeps updated_at strictly increasing within one millisecond", async () => {
			vi.mocked(repository.getTrigger).mockResolvedValue(row({ updated_at: NOW }));

			await service.editTrigger(USER, { id: ID, name: "Video" });

			expect(repository.updateTrigger).toHaveBeenCalledWith(USER, ID, { name: "Video", updated_at: NOW + 1 });
		});

		it("refuses a stale edit and returns the current trigger", async () => {
			const result = await service.editTrigger(USER, { id: ID, name: "Video", expectedUpdatedAt: NOW - 5000 });

			expect(result).toMatchObject({ Success: false, Refusal: "conflict", Trigger: { Name: "YouTube", UpdatedAt: NOW - 1000 } });
			expect(repository.updateTrigger).not.toHaveBeenCalled();
		});

		it("accepts an edit made against the stored version", async () => {
			const result = await service.editTrigger(USER, { id: ID, name: "Video", expectedUpdatedAt: NOW - 1000 });

			expect(result.Success).toBe(true);
		});

		it("refuses an unknown trigger", async () => {
			vi.mocked(repository.getTrigger).mockResolvedValue(undefined);

			const result = await service.editTrigger(USER, { id: ID, name: "Video" });

			expect(result).toMatchObject({ Success: false, Refusal: "not_found" });
		});

		it.each([
			["no fields", { id: ID }],
			["a malformed expectedUpdatedAt", { id: ID, name: "Video", expectedUpdatedAt: "soon" }],
			["a malformed id", { id: "x", name: "Video" }],
			["an invalid rule", { id: ID, definition: { ...DEFINITION, event: "hover" } }],
		])("refuses %s", async (_, input) => {
			const result = await service.editTrigger(USER, input);

			expect(result).toMatchObject({ Success: false, Refusal: "invalid" });
			expect(repository.updateTrigger).not.toHaveBeenCalled();
		});
	});

	describe("deleteTrigger", () => {
		it("deletes the account's trigger", async () => {
			vi.mocked(repository.deleteTrigger).mockResolvedValue(true);

			expect(await service.deleteTrigger(USER, ID)).toMatchObject({ Success: true });
			expect(repository.deleteTrigger).toHaveBeenCalledWith(USER, ID);
		});

		it("says when there was nothing to delete", async () => {
			vi.mocked(repository.deleteTrigger).mockResolvedValue(false);

			expect(await service.deleteTrigger(USER, ID)).toMatchObject({ Success: false });
		});

		it("refuses a malformed id", async () => {
			expect(await service.deleteTrigger(USER, 4)).toMatchObject({ Success: false });
			expect(repository.deleteTrigger).not.toHaveBeenCalled();
		});
	});

	describe("reorderTriggers", () => {
		beforeEach(() => {
			vi.mocked(repository.getTriggersByUserId).mockResolvedValue([row(), row({ id: 2, uuid: OTHER_ID, position: 1 })]);
		});

		it("writes each position in the order given", async () => {
			const result = await service.reorderTriggers(USER, [OTHER_ID, ID]);

			expect(result.Success).toBe(true);
			expect(repository.setPosition).toHaveBeenNthCalledWith(1, USER, OTHER_ID, 0);
			expect(repository.setPosition).toHaveBeenNthCalledWith(2, USER, ID, 1);
		});

		it.each([
			["a list missing a trigger", [ID]],
			["a list naming an unknown trigger", [ID, "a3a0e1f2-8a46-4b46-9a3c-1f1f1f1f1f1f"]],
			["a repeated trigger", [ID, ID]],
			["something other than a list", ID],
		])("refuses %s", async (_, ids) => {
			const result = await service.reorderTriggers(USER, ids);

			expect(result.Success).toBe(false);
			expect(repository.setPosition).not.toHaveBeenCalled();
		});
	});
});
