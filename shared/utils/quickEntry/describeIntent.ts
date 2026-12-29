import { DateTime } from "luxon";
import { clockPattern, type HourCycle } from "../clockFormat";
import type { QuickIntent } from "./types";

export function describeIntent(intent: QuickIntent, zone: string, now: number, hourCycle: HourCycle = "h23"): string {
	const clock = clockPattern(hourCycle);
	if (intent.Kind === "navigate") return `Go to ${intent.Label}`;
	if (intent.Kind === "stop") {
		const started = DateTime.fromSeconds(intent.ExpectedStartTime, {
			zone,
			locale: "en",
		});
		const today = DateTime.fromSeconds(now, { zone }).hasSame(started, "day");
		return `Stop the timer started ${started.toFormat(today ? clock : `ccc d LLL ${clock}`)} and save it as an entry.`;
	}
	const bucket = `${intent.BucketCode} (${intent.BucketName})`;
	const suffix = [
		intent.TagCodes.map((code) => `#${code}`).join(" "),
		intent.Description,
	]
		.filter(Boolean)
		.join(" · ");
	let preview: string;
	if (intent.Kind === "log") {
		const start = DateTime.fromSeconds(intent.StartTime, {
			zone,
			locale: "en",
		});
		const end = DateTime.fromSeconds(intent.EndTime, { zone, locale: "en" });
		const elapsed = intent.EndTime - intent.StartTime;
		const minutes = Math.floor(elapsed / 60);
		const seconds = elapsed % 60 ? ` ${elapsed % 60}s` : "";
		const crossesDay = start.toISODate() !== end.toISODate();
		preview = `Log ${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m${seconds} to ${bucket} · ${start.toFormat(`ccc d LLL yyyy ${clock} ZZ`)}–${end.toFormat(crossesDay ? `ccc d LLL yyyy ${clock} ZZ` : `${clock} ZZ`)} ${zone}${crossesDay ? " (crosses midnight)" : ""}`;
	} else if (intent.Kind === "switch") {
		const minutes = Math.floor(intent.SplitTimeAgo / 60);
		const seconds = intent.SplitTimeAgo % 60;
		const elapsed = [minutes ? `${minutes}m` : "", seconds ? `${seconds}s` : ""].filter(Boolean).join(" ");
		preview = `Switch to ${bucket} · ${elapsed ? `${elapsed} ago` : "now"}. Save the previous timer; replace its tags for the continuing timer.`;
	} else preview = `Start tracking ${bucket} · now`;
	return suffix ? `${preview} · ${suffix}` : preview;
}
