// Usage: node /tmp/cockpit-shoot.mjs <outDir> <name=path|action>...
// Logs in through the API, then shoots each named page. Special actions:
//   "light:" prefix  -> daylight mode for that shot
//   "mobile:" prefix -> 390x844 viewport
//   "palette:" prefix -> open the command palette before shooting
import { chromium } from "@playwright/test";
import path from "node:path";

const base = "http://localhost:3110";
const [outDir, ...shots] = process.argv.slice(2);

const browser = await chromium.launch();

async function makeContext(mobile) {
	const context = await browser.newContext({
		viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
		deviceScaleFactor: mobile ? 2 : 1,
		isMobile: mobile,
		hasTouch: mobile,
		timezoneId: "America/New_York",
		colorScheme: "dark",
	});
	const login = await context.request.post(`${base}/api/auth/login`, {
		data: { email: "cockpit@timehex.test", password: "CockpitDesign2026!", rememberMe: true },
	});
	const body = await login.json();
	if (!body.Success) throw new Error("login failed: " + JSON.stringify(body));
	return context;
}

const desktop = await makeContext(false);
const mobile = await makeContext(true);

for (const shot of shots) {
	const [name, spec] = shot.split("=");
	let target = spec;
	let light = false, isMobile = false, palette = false, full = false, loggedOut = false;
	for (;;) {
		if (target.startsWith("light:")) { light = true; target = target.slice(6); continue; }
		if (target.startsWith("mobile:")) { isMobile = true; target = target.slice(7); continue; }
		if (target.startsWith("palette:")) { palette = true; target = target.slice(8); continue; }
		if (target.startsWith("full:")) { full = true; target = target.slice(5); continue; }
		if (target.startsWith("out:")) { loggedOut = true; target = target.slice(4); continue; }
		break;
	}
	let context = isMobile ? mobile : desktop;
	if (loggedOut) {
		context = await browser.newContext({ viewport: isMobile ? { width: 390, height: 844 } : { width: 1440, height: 900 }, timezoneId: "America/New_York", colorScheme: "dark" });
	}
	const page = await context.newPage();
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
	const file = path.join(outDir, `${name}.png`);
	await page.screenshot({ path: file, fullPage: full });
	const errors = [];
	page.on("pageerror", (e) => errors.push(e.message));
	console.log(`shot ${file}`);
	await page.close();
	if (loggedOut) await context.close();
}

await browser.close();
