import { describe, expect, it } from "vitest";
import {
	API_CHANGELOG,
	API_SUPPORT_MONTHS,
	API_VERSION,
	type ApiChange,
	type ApiVersionEntry,
	currentApiVersion,
	MINIMUM_CLIENT_API_VERSION,
	minimumClientApiVersion,
} from "~~/shared/api/changelog";

/** Everything wrong with a changelog, against the rules at the top of `shared/api/changelog.ts`. */
function problems(changelog: readonly ApiVersionEntry[]): string[] {
	const found: string[] = [];
	const byVersion = new Map(changelog.map((entry) => [entry.version, entry]));

	changelog.forEach((entry, index) => {
		const name = `Version ${entry.version}`;
		if (entry.version !== changelog.length - index) found.push(`${name} is out of order`);
		if (!isDate(entry.date)) found.push(`${name} has no valid date`);
		const previous = changelog[index + 1];
		if (previous != null && entry.date < previous.date) found.push(`${name} is dated before version ${previous.version}`);
		if (entry.changes.length === 0) found.push(`${name} describes no change`);

		for (const change of entry.changes) {
			if (change.text.trim() === "") found.push(`${name} has a change with no text`);
			if (change.kind !== "removed") continue;

			const deprecation = byVersion.get(change.deprecatedIn);
			if (deprecation == null || change.deprecatedIn > entry.version) {
				found.push(`${name} removes something deprecated in version ${change.deprecatedIn}, which is not an earlier version`);
			} else if (change.security !== true) {
				if (!deprecation.changes.some((earlier) => earlier.kind === "deprecated")) {
					found.push(`${name} removes something version ${change.deprecatedIn} did not deprecate`);
				}
				if (entry.date < supportedUntil(deprecation.date)) {
					found.push(`${name} removes something before ${supportedUntil(deprecation.date)}`);
				}
			}
		}
	});
	return found;
}

function isDate(date: string): boolean {
	const parsed = new Date(`${date}T00:00:00Z`);
	return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

/** `API_SUPPORT_MONTHS` after a date, on the month's last day when it has no such day. */
function supportedUntil(date: string): string {
	const [year, month, day] = date.split("-").map(Number) as [number, number, number];
	const lastDay = new Date(Date.UTC(year, month + API_SUPPORT_MONTHS, 0)).getUTCDate();
	return new Date(Date.UTC(year, month - 1 + API_SUPPORT_MONTHS, Math.min(day, lastDay))).toISOString().slice(0, 10);
}

const added: ApiChange = { kind: "added", text: "New" };
const deprecated: ApiChange = { kind: "deprecated", text: "Old" };

describe("the API changelog", () => {
	it("follows its own rules", () => {
		expect(problems(API_CHANGELOG)).toEqual([]);
	});

	it("gives the server its two numbers", () => {
		expect(API_VERSION).toBe(API_CHANGELOG[0]!.version);
		expect(MINIMUM_CLIENT_API_VERSION).toBeGreaterThanOrEqual(1);
		expect(MINIMUM_CLIENT_API_VERSION).toBeLessThanOrEqual(API_VERSION);
	});
});

describe("the version numbers", () => {
	it("leave the minimum alone until something is removed", () => {
		const changelog: ApiVersionEntry[] = [
			{ version: 3, date: "2027-02-01", changes: [added] },
			{ version: 2, date: "2027-01-01", changes: [deprecated] },
			{ version: 1, date: "2026-12-26", changes: [added] },
		];
		expect(currentApiVersion(changelog)).toBe(3);
		expect(minimumClientApiVersion(changelog)).toBe(1);
	});

	it("raise the minimum to the version that deprecated what is gone", () => {
		expect(minimumClientApiVersion([
			{ version: 4, date: "2027-09-01", changes: [added, { kind: "removed", text: "Gone", deprecatedIn: 2 }] },
			{ version: 3, date: "2027-02-01", changes: [added] },
			{ version: 2, date: "2027-01-01", changes: [deprecated] },
			{ version: 1, date: "2026-12-26", changes: [added] },
		])).toBe(2);
	});
});

describe("the changelog rules", () => {
	const history = (removal: ApiVersionEntry): ApiVersionEntry[] => [
		removal,
		{ version: 2, date: "2027-08-31", changes: [deprecated] },
		{ version: 1, date: "2026-12-26", changes: [added] },
	];
	const removal = (date: string, change: Partial<ApiChange> = {}) =>
		history({ version: 3, date, changes: [{ kind: "removed", text: "Gone", deprecatedIn: 2, ...change } as ApiChange] });

	it("hold a removal back for the support period", () => {
		expect(problems(removal("2028-02-28"))).toEqual(["Version 3 removes something before 2028-02-29"]);
		expect(problems(removal("2028-02-29"))).toEqual([]);
	});

	it("let a security fix through at once", () => {
		expect(problems(removal("2027-09-01", { deprecatedIn: 3, security: true }))).toEqual([]);
	});

	it("refuse a removal nobody was told about", () => {
		expect(problems(removal("2028-03-01", { deprecatedIn: 1 }))).toEqual(["Version 3 removes something version 1 did not deprecate"]);
		expect(problems(removal("2028-03-01", { deprecatedIn: 9 }))).toHaveLength(1);
	});

	it("refuse a gap, a date out of order and an empty entry", () => {
		expect(problems([
			{ version: 3, date: "2026-01-01", changes: [] },
			{ version: 1, date: "2026-12-26", changes: [added] },
		])).toEqual([
			"Version 3 is out of order",
			"Version 3 is dated before version 1",
			"Version 3 describes no change",
		]);
	});
});
