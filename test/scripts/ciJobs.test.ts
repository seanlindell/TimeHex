import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { JOBS, jobsFor } from "../../scripts/ci-jobs.mjs";

const WORKFLOWS = resolve(__dirname, "../../.github/workflows");

/** Every job in the workflows, as "<workflow name> / <job name>", with its text. */
function workflowJobs(): { name: string; text: string }[] {
	return readdirSync(WORKFLOWS).filter((file) => /\.ya?ml$/.test(file)).flatMap((file) => {
		const text = readFileSync(join(WORKFLOWS, file), "utf8");
		const workflow = /^name: (.+)$/m.exec(text)![1];
		return text.split(/^jobs:$/m)[1]!.split(/^ {2}(?=[\w-]+:$)/m).slice(1)
			.map((job) => ({ name: `${workflow} / ${/^ {4}name: (.+)$/m.exec(job)?.[1]}`, text: job }));
	});
}

describe("the local CI jobs", () => {
	it("are the workflows' jobs, so add or remove one in both places", () => {
		expect(JOBS.map((job) => job.name).sort()).toEqual(workflowJobs().map((job) => job.name).sort());
	});

	it.each(workflowJobs())("$name runs on GitHub unless it is switched off, also where the variable is missing", ({ text }) => {
		expect(text).toContain("\n    if: vars.RUN_GITHUB_CI != 'false' || github.event_name == 'workflow_dispatch'\n");
	});

	const web = ["CI / Lint, typecheck & test", "CI / Browser extension", "CI / Integration tests (PostgreSQL)", "CI / Browser tests (Playwright)"];
	const ios = "iOS CI / Lint, build & test";
	const android = "Android CI / Lint, build & test";

	it.each([
		{ files: ["app/pages/index.vue"], expected: web },
		{ files: ["ios/TimeHex/App.swift"], expected: [ios] },
		{ files: ["ios/TimeHex/App.swift", "README.md"], expected: [...web, ios] },
		{ files: ["android/app/build.gradle.kts"], expected: [android] },
		{ files: ["android/app/build.gradle.kts", "ios/TimeHex/App.swift"], expected: [ios, android] },
		{ files: ["shared/utils/timezoneAliases.json"], expected: [...web, ios, android] },
		// The iOS and Mac apps carry the Safari build of the extension.
		{ files: ["extension/lib/runner.ts"], expected: [...web, ios] },
		{ files: ["shared/triggers/definition.ts"], expected: [...web, ios] },
		{ files: ["shared/utils/clockFormat.ts"], expected: [...web, ios] },
		{ files: [], expected: [...web, ios, android] },
	])("for a change to $files", ({ files, expected }) => {
		expect(jobsFor(files).map((job) => job.name)).toEqual(expected);
	});
});
