import { browser } from "wxt/browser";
import type { AccountCache, Settings } from "./storage";

/** At most four characters fit on the toolbar badge. */
export function badgeText(code: string | null | undefined): string {
	return (code ?? "").trim().slice(0, 4);
}

/** Black or white, whichever reads better on `background` (a `#rgb` or `#rrggbb` colour). */
export function textColorOn(background: string): string {
	const hex = background.replace("#", "");
	const full = hex.length === 3 ? [...hex].map((digit) => digit + digit).join("") : hex;
	if (!/^[0-9a-f]{6}$/i.test(full)) return "#ffffff";
	const [r, g, b] = [0, 2, 4].map((offset) => Number.parseInt(full.slice(offset, offset + 2), 16) / 255);
	const linear = (channel: number) => (channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
	const luminance = 0.2126 * linear(r!) + 0.7152 * linear(g!) + 0.0722 * linear(b!);
	return luminance > 0.4 ? "#000000" : "#ffffff";
}

function isColor(value: string | null | undefined): value is string {
	return value != null && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(value);
}

/** Shows the running timer's bucket code, in its colour, on the toolbar icon. */
export async function updateBadge(cache: AccountCache | null, settings: Settings): Promise<void> {
	const action = browser.action;
	const flow = cache?.flow;
	if (!settings.showBadge || flow == null || !flow.IsRunning) {
		await action.setBadgeText({ text: "" });
		await action.setTitle({ title: "TimeHex" });
		return;
	}

	const color = isColor(flow.TimeBucketColor) ? flow.TimeBucketColor : "#047857";
	await action.setBadgeText({ text: badgeText(flow.TimeBucketCode) || "●" });
	await action.setBadgeBackgroundColor({ color });
	// Not every browser can colour the badge's text (Safari keeps its own).
	await action.setBadgeTextColor?.({ color: textColorOn(color) }).catch(() => undefined);
	await action.setTitle({ title: `TimeHex: ${flow.TimeBucketName ?? "timer"} running` });
}

/** Where there are no notifications (Safari): an "!" on the icon, with the message as its tooltip. */
export async function flagOnBadge(message: string): Promise<void> {
	await browser.action.setBadgeText({ text: "!" });
	await browser.action.setBadgeBackgroundColor({ color: "#b45309" });
	await browser.action.setTitle({ title: `TimeHex: ${message}` });
}
