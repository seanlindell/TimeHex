import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { API_VERSION } from "~~/shared/api/changelog";
import {
	CONTRACT_FILE,
	contractChanges,
	currentContract,
	recordingRefusal,
	type RecordedContract,
} from "~~/test/openapi/apiContract";

/**
 * `pnpm api:contract`: records the shape of the API in
 * `test/openapi/apiContract.json`, after comparing it with the one on
 * `origin/main`. Refuses a changed shape that has no new version in
 * `shared/api/changelog.ts`, which says how to describe a change.
 */

function git(...args: string[]): string | null {
	try {
		return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024 });
	} catch {
		return null;
	}
}

if (git("fetch", "--quiet", "origin", "main") == null) {
	console.warn("Could not fetch origin/main; comparing with the copy already here.");
}
const mainBranch = git("rev-parse", "--verify", "--quiet", "origin/main")?.trim();
if (mainBranch == null) {
	console.error("There is no origin/main to compare with, so a missing API version would go unnoticed.");
	process.exit(1);
}

// Compared with main itself rather than the merge base: a version another
// branch has merged in the meantime is taken.
const recorded = git("show", `${mainBranch}:${CONTRACT_FILE}`);
const released = recorded == null ? null : (JSON.parse(recorded) as RecordedContract);
const next: RecordedContract = { version: API_VERSION, contract: currentContract() };

const changes = released == null ? [] : contractChanges(released.contract, next.contract);
if (released == null) console.log("No contract on origin/main yet.");
else if (changes.length === 0) console.log("Same shape as origin/main.");
else console.log(`Changes since origin/main (version ${released.version}):\n${changes.join("\n")}\n`);

const refusal = recordingRefusal(released, next);
if (refusal != null) {
	console.error(refusal);
	process.exit(1);
}

writeFileSync(CONTRACT_FILE, `${JSON.stringify(next, null, "\t")}\n`);
console.log(`Recorded API version ${next.version} in ${CONTRACT_FILE}.`);
if (changes.some((change) => !change.startsWith("+"))) {
	console.log("Something was removed or altered above. If an app already in use would trip over it, keep the old form for now: see the rules in shared/api/changelog.ts.");
}
