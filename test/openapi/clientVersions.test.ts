import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { API_VERSION, MINIMUM_CLIENT_API_VERSION } from "~~/shared/api/changelog";

/** Where each client keeps its two numbers (the rules are in `shared/api/changelog.ts`). */
const CLIENTS = [
	{ name: "iOS", file: "ios/TimeHexShared/Networking/ServerCompatibility.swift", builtFor: /static let builtFor = (\d+)/, oldest: /static let oldestServer = (\d+)/ },
	{ name: "Android", file: "android/app/src/main/java/net/timehex/app/api/ServerCompatibility.kt", builtFor: /const val BUILT_FOR = (\d+)/, oldest: /const val OLDEST_SERVER = (\d+)/ },
	{ name: "extension", file: "extension/lib/version.ts", builtFor: /export const BUILT_FOR_API_VERSION = (\d+)/, oldest: /export const OLDEST_SERVER_API_VERSION = (\d+)/ },
];

describe.each(CLIENTS)("the $name client's version numbers", ({ file, builtFor, oldest }) => {
	const source = readFileSync(file, "utf8");
	const read = (pattern: RegExp) => Number(pattern.exec(source)?.[1]);

	it("name versions that exist, oldest first", () => {
		expect(read(builtFor)).toBeLessThanOrEqual(API_VERSION);
		expect(read(oldest)).toBeLessThanOrEqual(read(builtFor));
	});

	it("are recent enough for the server in this commit", () => {
		expect(read(builtFor), "Move the client off what was removed, then raise its number").toBeGreaterThanOrEqual(MINIMUM_CLIENT_API_VERSION);
	});
});
