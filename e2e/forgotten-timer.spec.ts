import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "./support/fixtures";
import type { CurrentFlowView } from "../shared/types/view/CurrentFlowView";

test("a fast device clock does not flag a newly started timer as forgotten", async ({ page, nav, api, request }) => {
    const bucket = await api.createBucket();
    const response = await request.post("/api/flow/new", { data: { timeBucketId: bucket.Id } });
    expect((await response.json()).Success).toBe(true);
    try {
        const current = await (await request.get("/api/flow/current")).json() as CurrentFlowView;
        expect(current.Duration).toBeLessThan(60);
        await page.clock.setFixedTime(new Date(Date.now() + 26 * 3600 * 1000));
        await nav.open("/dashboard");
        await expect(page.getByRole("region", { name: "Timer reminder" })).toBeHidden();
    } finally {
        expect((await (await request.post("/api/flow/stop")).json()).Success).toBe(true);
    }
});

test("a fast device clock does not flag a timer that starts while the page is open", async ({ page, nav, api, request }) => {
    const bucket = await api.createBucket();
    await page.clock.setFixedTime(new Date(Date.now() + 26 * 3600 * 1000));
    await nav.open("/dashboard");
    await expect(page.getByText("Nothing running").first()).toBeVisible();
    // Record whether the banner shows at all, even for a moment: until a
    // timer is read, the page only has the device's clock to go on.
    await page.evaluate(() => {
        const seen = () => document.querySelector('section[aria-label="Timer reminder"]') != null;
        (window as unknown as { bannerSeen: boolean }).bannerSeen = seen();
        new MutationObserver(() => { if (seen()) (window as unknown as { bannerSeen: boolean }).bannerSeen = true; })
            .observe(document.body, { childList: true, subtree: true });
    });
    const response = await request.post("/api/flow/new", { data: { timeBucketId: bucket.Id } });
    expect((await response.json()).Success).toBe(true);
    try {
        const started = await (await request.get("/api/flow/current")).json() as CurrentFlowView;
        // Started on another device: the page learns of it from a refresh.
        await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
        // Wait until the guard has taken the new timer in. It records input
        // against a timer only once it knows that timer and is showing no
        // reminder for it, keyed `<user>:<flow id>:<start>`, so this also
        // fails if the reminder is up.
        await expect.poll(async () => {
            await page.evaluate(() => window.dispatchEvent(new PointerEvent("pointerdown")));
            return page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem("timehex-timer-reminders") ?? "{}")));
        }).toContainEqual(expect.stringContaining(`:${started.Id}:`));
        expect(await page.evaluate(() => (window as unknown as { bannerSeen: boolean }).bannerSeen)).toBe(false);
    } finally {
        expect((await (await request.post("/api/flow/stop")).json()).Success).toBe(true);
    }
});

test("forgotten timer can snooze, pick an end, and stop now on signed-in pages @mobile", async ({ page, nav, api, request, account }) => {
    const bucket = await api.createBucket();
    const tag = await api.createTag();
    const startTime = Math.floor(Date.now() / 1000) - 10 * 3600;
    const start = async () => {
        const response = await request.post("/api/flow/new", { data: { timeBucketId: bucket.Id, startTime, newTags: [tag.Id] } });
        expect((await response.json()).Success).toBe(true);
    };
    await start();
    // Unknown preferences must not opt an account into reminders. Recover on
    // visibility rather than waiting for a layout remount or settings save.
    // SSR can populate the initial data; force the failed client refresh.
    await page.route("**/api/user/settings", (route) => route.fulfill({ status: 400, body: "Failed settings" }));
    await nav.open("/dashboard");
    const banner = page.getByRole("region", { name: "Timer reminder" });
    const failedSettings = page.waitForResponse((response) => response.url().endsWith("/api/user/settings") && response.status() === 400);
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await failedSettings;
    await expect(banner).toBeHidden();
    // Whether the timer is overdue can't be told meanwhile, so input now
    // mustn't become the "last activity" the stop dialog later suggests.
    await page.getByRole("heading", { name: "Dashboard", exact: true }).click();
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    const duringFailure = await page.evaluate(() => JSON.parse(localStorage.getItem("timehex-timer-reminders") ?? "{}") as Record<string, { lastSeen?: number }>);
    expect(Object.values(duringFailure).some((entry) => entry.lastSeen != null)).toBe(false);
    await page.unroute("**/api/user/settings");
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(banner).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "Still going?" })).toHaveText("Still going? Your timer needs a check.");
    await expect(banner).toContainText("Running for 10h");
    const scan = await new AxeBuilder({ page }).include('section[aria-label="Timer reminder"]').withTags(["wcag2a", "wcag2aa", "wcag22aa"]).analyze();
    expect(scan.violations).toEqual([]);
    await banner.getByRole("button", { name: "Keep going" }).click();
    await expect(banner).toBeHidden();
    await nav.to("Settings");
    await expect(page.getByText("Forgotten timer reminder", { exact: true })).toBeVisible();
    await expect(banner).toBeHidden();
    await page.reload();
    await expect(banner).toBeHidden();
    // Editing tags keeps both snooze and its prior activity observation.
    const extraTag = await api.createTag();
    expect((await (await request.post("/api/flow/add-tag", { data: { tagId: extraTag.Id } })).json()).Success).toBe(true);
    const beforeEdit = await page.evaluate(() => JSON.parse(localStorage.getItem("timehex-timer-reminders") ?? "{}"));
    await page.reload();
    await expect(banner).toBeHidden();
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("timehex-timer-reminders") ?? "{}"))).toEqual(beforeEdit);
    // A failed background poll must not erase snooze/activity across tabs.
    await page.route("**/api/flow/current", (route) => route.fulfill({ status: 400, body: "Failed poll" }));
    const failedPoll = page.waitForResponse((response) => response.url().endsWith("/api/flow/current") && response.status() === 400);
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await failedPoll;
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("timehex-timer-reminders") ?? "{}"))).toEqual(beforeEdit);
    await page.unroute("**/api/flow/current");
    const recoveredPoll = page.waitForResponse((response) => response.url().endsWith("/api/flow/current") && response.ok());
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await recoveredPoll;
    await expect(banner).toBeHidden();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("timehex-timer-reminders") ?? "{}"))).toEqual(beforeEdit);
    // Snooze belongs to the exact flow generation. A replacement start makes
    // the reminder eligible again without changing the account preference.
    const freshStart = startTime - 60;
    expect((await (await request.post("/api/flow/replace", { data: { timeBucketId: bucket.Id, startTime: freshStart } })).json()).Success).toBe(true);
    await nav.open("/buckets");
    await expect(banner).toBeVisible();
    await expect.poll(() => page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem("timehex-timer-reminders") ?? "{}")))).toEqual([]);
    const opener = banner.getByRole("button", { name: "Stop at…", exact: true });
    await opener.click();
    const dialog = page.getByRole("dialog", { name: "Stop timer at…" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("No earlier browser activity was recorded.", { exact: false })).toBeVisible();
    // The entry form's picker, so no separate UTC offset to fill in.
    await expect(dialog.getByText("UTC offset")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();
    // Replacing the timer while the dialog is open closes it, so a stop can
    // only ever go to the timer on screen.
    await opener.click();
    await expect(dialog).toBeVisible();
    const replacedStart = freshStart - 60;
    expect((await (await request.post("/api/flow/replace", { data: { timeBucketId: bucket.Id, startTime: replacedStart } })).json()).Success).toBe(true);
    const currentRead = () => page.waitForResponse((response) => response.url().endsWith("/api/flow/current") && response.ok());
    let settled = currentRead();
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(dialog).toBeHidden();
    await settled;
    // Replaced again before the dialog opens, with no poll in between: opening
    // it checks the timer, finds a different one and closes again.
    const stopStart = replacedStart - 60;
    expect((await (await request.post("/api/flow/replace", { data: { timeBucketId: bucket.Id, startTime: stopStart } })).json()).Success).toBe(true);
    // Two reads: the dialog's own check, then the refresh it starts on
    // finding a different timer.
    let reads = 0;
    settled = page.waitForResponse((response) => response.url().endsWith("/api/flow/current") && response.ok() && ++reads === 2);
    await opener.click();
    await settled;
    await expect(dialog).toBeHidden();
    // A failed check leaves the dialog open: the server still guards the stop.
    await page.route("**/api/flow/current", (route) => route.fulfill({ status: 400, body: "Failed check" }), { times: 1 });
    const failedCheck = page.waitForResponse((response) => response.url().endsWith("/api/flow/current") && response.status() === 400);
    await opener.click();
    await failedCheck;
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Stop at chosen time" }).click();
    await expect(dialog).toBeHidden();
    await expect(banner).toBeHidden();
    const current = await (await request.get("/api/flow/current")).json() as CurrentFlowView;
    expect(current.IsRunning).toBe(false);
    // Assert persisted interval and tag, not only that the dialog disappeared.
    const result = await request.get("/api/entry/summary", { params: { startTime: stopStart - 1, endTime: Math.floor(Date.now() / 1000) + 1, minimumDuration: 0 }, headers: { Authorization: account.apiKey } });
    const entries = await result.json() as { StartTime: number; EndTime: number; Tags: { Id: number }[] }[];
    expect(entries.some((entry) => entry.StartTime === stopStart && entry.EndTime === stopStart + 4 * 3600 && entry.Tags.some((t) => t.Id === tag.Id))).toBe(true);
    await start();
    await nav.open("/dashboard");
    // Stop now must use server time even on a device whose clock is ahead.
    await page.clock.setFixedTime(new Date(Date.now() + 60000));
    await banner.getByRole("button", { name: "Stop now", exact: true }).click();
    await expect(banner).toBeHidden();
    await expect(page.getByText("Nothing running")).toBeVisible();
    // Signing out leaves nothing about the account in this browser.
    await start();
    await nav.open("/dashboard");
    await banner.getByRole("button", { name: "Keep going" }).click();
    await expect.poll(() => page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem("timehex-timer-reminders") ?? "{}")).length)).toBe(1);
    await nav.logout();
    await expect.poll(() => page.evaluate(() => localStorage.getItem("timehex-timer-reminders"))).toBeNull();
    // The worker's account is shared with later tests: leave no timer running.
    expect((await (await request.post("/api/flow/stop")).json()).Success).toBe(true);
});
