// Screenshots for the Cockpit design exploration.
//
// Usage, from the repository root, against a dev server on :3110 that holds the
// seeded design account:
//
//   node docs/design-explorations/cockpit/shoot.mjs <outDir> <name>=<prefixes><path> ...
//
// Each shot signs in through the API and saves <outDir>/<name>.png. Prefixes,
// in any order, before the path:
//   out:      no session (landing, login)
//   light:    the daylight panel instead of the dark one
//   mobile:   a 390x844 phone viewport
//   full:     the whole page, not just the viewport
//   palette:  open the command palette first
//   sheet:    open the mobile status sheet first
//   start:    open the start/switch dialog first
//   run:      run the query and open its entries
//   tall:     a 1440x1340 desktop viewport, for a page longer than a laptop screen
//   open:     expand every collapsed section in the page first
//   edit:     put the dashboard into Customize mode first
import { chromium } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const base = "http://localhost:3110";
const [outDir, ...shots] = process.argv.slice(2);

const browser = await chromium.launch();

// One sign-in, kept on disk and reused by every context and every later run:
// the app allows ten logins an hour per address, and a shot per login spends
// that in a couple of runs.
const sessionFile = process.env.COCKPIT_SESSION_FILE ?? path.join(os.tmpdir(), "cockpit-shoot-session.json");

async function ensureSession() {
	if (fs.existsSync(sessionFile)) {
		const probe = await browser.newContext({ storageState: sessionFile });
		const answer = await probe.request.get(`${base}/api/user/timezone`);
		await probe.close();
		if (answer.ok()) return;
	}
	const context = await browser.newContext();
	const login = await context.request.post(`${base}/api/auth/login`, {
		data: { email: "cockpit@timehex.test", password: "CockpitDesign2026!", rememberMe: true },
	});
	const body = await login.json();
	if (!body.Success) throw new Error("login failed: " + JSON.stringify(body));
	await context.storageState({ path: sessionFile });
	await context.close();
}

async function makeContext(mobile, height = 900) {
	return browser.newContext({
		viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height },
		deviceScaleFactor: mobile ? 2 : 1,
		isMobile: mobile,
		hasTouch: mobile,
		timezoneId: "America/New_York",
		colorScheme: "dark",
		storageState: sessionFile,
	});
}

await ensureSession();
const desktop = await makeContext(false);
const mobile = await makeContext(true);
const tallDesktop = await makeContext(false, 1340);

for (const shot of shots) {
	const [name, spec] = shot.split("=");
	let target = spec;
	let light = false, isMobile = false, palette = false, full = false, loggedOut = false;
	let sheet = false, start = false, runQuery = false, tall = false, openAll = false, edit = false;
	for (;;) {
		if (target.startsWith("light:")) { light = true; target = target.slice(6); continue; }
		if (target.startsWith("mobile:")) { isMobile = true; target = target.slice(7); continue; }
		if (target.startsWith("palette:")) { palette = true; target = target.slice(8); continue; }
		if (target.startsWith("full:")) { full = true; target = target.slice(5); continue; }
		if (target.startsWith("out:")) { loggedOut = true; target = target.slice(4); continue; }
		if (target.startsWith("sheet:")) { sheet = true; target = target.slice(6); continue; }
		if (target.startsWith("start:")) { start = true; target = target.slice(6); continue; }
		if (target.startsWith("run:")) { runQuery = true; target = target.slice(4); continue; }
		if (target.startsWith("tall:")) { tall = true; target = target.slice(5); continue; }
		if (target.startsWith("open:")) { openAll = true; target = target.slice(5); continue; }
		if (target.startsWith("edit:")) { edit = true; target = target.slice(5); continue; }
		break;
	}
	let context = isMobile ? mobile : tall ? tallDesktop : desktop;
	if (loggedOut) {
		context = await browser.newContext({ viewport: isMobile ? { width: 390, height: 844 } : { width: 1440, height: 900 }, timezoneId: "America/New_York", colorScheme: "dark" });
	}
	const page = await context.newPage();
	const errors = [];
	page.on("pageerror", (e) => errors.push(e.message));
	page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
	await page.addInitScript((mode) => { localStorage.setItem("nuxt-color-mode", mode); }, light ? "light" : "dark");
	await page.goto(base + target, { waitUntil: "networkidle" });
	await page.waitForTimeout(900);
	// The dev server's DevTools pill is not part of the design.
	await page.evaluate(() => {
		document.querySelectorAll('[id^="nuxt-devtools"], iframe[src*="__nuxt_devtools__"], nuxt-devtools-frame').forEach((el) => el.remove());
		document.querySelectorAll('body > div').forEach((el) => { if (el.shadowRoot && el.id !== '__nuxt') el.remove(); });
	});
	if (palette) {
		await page.keyboard.press("Meta+k");
		await page.waitForTimeout(600);
	}
	if (openAll) {
		// Section titles only: a dialog's trigger button carries aria-expanded too.
		for (const button of await page.locator('main :is(h2, h3) > button[aria-expanded="false"]').all()) await button.click();
		await page.waitForTimeout(900);
	}
	if (edit) {
		await page.getByRole("button", { name: "Customize" }).click();
		await page.waitForTimeout(500);
	}
	if (sheet) {
		await page.getByRole("button", { name: "Open status" }).click();
		await page.waitForTimeout(900);
	}
	if (start) {
		await page.keyboard.press("Meta+s");
		await page.waitForTimeout(700);
	}
	if (runQuery) {
		await page.getByRole("button", { name: "Run query" }).click();
		await page.waitForTimeout(1500);
		await page.getByRole("button", { name: "Entries" }).click();
		await page.waitForTimeout(700);
	}
	const file = path.join(outDir, `${name}.png`);
	await page.screenshot({ path: file, fullPage: full });
	console.log(`shot ${file}${errors.length ? "\n  errors: " + errors.slice(0, 4).join("\n          ") : ""}`);
	await page.close();
	if (loggedOut) await context.close();
}

await browser.close();
