import { afterEach, expect, it, vi } from "vitest";
import { resolve } from "../helpers/container";
import { waitForBlockedStatement } from "../helpers/database";
import { createUser } from "../helpers/factories";

afterEach(() => vi.restoreAllMocks());

it("keeps exactly one complete layout when two saves overlap", async () => {
	const user = await createUser();
	const service = resolve("dashboardWidgetService");
	const repository = resolve("dashboardWidgetRepository");
	const insert = repository.insertWidgets.bind(repository);

	let reachedInsert!: () => void;
	const deleted = new Promise<void>((resolve) => { reachedInsert = resolve; });
	let releaseInsert!: () => void;
	const proceed = new Promise<void>((resolve) => { releaseInsert = resolve; });

	// Keep the first save between DELETE and INSERT. A second DELETE
	// against the same initially empty layout has no row on which to wait.
	const pause = vi.spyOn(repository, "insertWidgets").mockImplementationOnce(async (rows) => {
		reachedInsert();
		await proceed;
		await insert(rows);
	});
	const first = service.saveDashboardWidgets(user.id, [{ widgetType: "current-flow" }]);
	let second: ReturnType<typeof service.saveDashboardWidgets> | undefined;
	let secondFinished = false;
	try {
		await Promise.race([deleted, first]);
		second = service.saveDashboardWidgets(user.id, [{ widgetType: "goals-progress" }])
			.finally(() => { secondFinished = true; });
		// The second save must actually wait on the per-account advisory lock
		// until the first save commits, rather than returning early or bypassing it.
		await waitForBlockedStatement("pg_advisory_xact_lock");
		expect(secondFinished).toBe(false);
	} finally {
		releaseInsert();
		await Promise.allSettled([first, second]);
		pause.mockRestore();
	}

	expect((await first).Success).toBe(true);
	expect((await second)?.Success).toBe(true);
	expect(secondFinished).toBe(true);
	const widgets = await service.getDashboardWidgets(user.id);
	expect(widgets.map(({ WidgetType, Position }) => ({ WidgetType, Position }))).toEqual([
		{ WidgetType: "goals-progress", Position: 0 },
	]);
});

it("COR-6: overlapping dashboard saves leave the later layout intact", async () => {
	const user = await createUser();
	const widgets = resolve("dashboardWidgetService");
	const repo = resolve("dashboardWidgetRepository");
	await widgets.saveDashboardWidgets(user.id, [{ widgetType: "time-activity-today" }]);

	let signalDeleted!: () => void;
	const deleted = new Promise<void>((done) => { signalDeleted = done; });
	let releaseFirst!: () => void;
	const proceed = new Promise<void>((done) => { releaseFirst = done; });
	const originalDelete = repo.deleteWidgetsByUserId.bind(repo);
	vi.spyOn(repo, "deleteWidgetsByUserId").mockImplementationOnce(async (userId) => {
		await originalDelete(userId);
		signalDeleted();
		await proceed;
	});

	const first = widgets.saveDashboardWidgets(user.id, [{ widgetType: "current-flow" }]);
	let second: ReturnType<typeof widgets.saveDashboardWidgets> | undefined;
	let secondFinished = false;
	try {
		await Promise.race([deleted, first]);
		second = widgets.saveDashboardWidgets(user.id, [{ widgetType: "bucket-totals" }])
			.finally(() => { secondFinished = true; });
		// The later save must block on the per-account advisory lock while the first is in flight.
		await waitForBlockedStatement("pg_advisory_xact_lock");
		expect(secondFinished).toBe(false);
	} finally {
		releaseFirst();
		await Promise.allSettled([first, second]);
	}

	expect(await first).toMatchObject({ Success: true });
	expect(await second).toMatchObject({ Success: true });
	expect(secondFinished).toBe(true);
	expect(
		(await widgets.getDashboardWidgets(user.id)).map(({ WidgetType, Position }) => ({ WidgetType, Position })),
	).toEqual([{ WidgetType: "bucket-totals", Position: 0 }]);
});
