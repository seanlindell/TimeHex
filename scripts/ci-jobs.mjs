/**
 * What `pnpm ci:local` runs: the jobs of `.github/workflows/`, one entry each,
 * with the same names and steps. `test/scripts/ciJobs.test.ts` fails when a
 * workflow has a job that is missing here.
 *
 * `scripts/ci-local.mjs` reads this file from the commit it is testing, so a
 * branch that adds a job is tested with that job.
 *
 * @typedef {{ name: string, run: string, cwd?: string, env?: Record<string, string> }} Step
 * @typedef {{ name: string, install?: boolean, appliesTo: (file: string) => boolean, steps: Step[] }} Job
 */

/** ci.yml's `paths-ignore`: everything except the iOS app. */
const web = (/** @type {string} */ file) => !file.startsWith("ios/");

/** ios-ci.yml's `paths`. */
const ios = (/** @type {string} */ file) =>
	file.startsWith("ios/") || file === "shared/utils/timezoneAliases.json" || file === ".github/workflows/ios-ci.yml";

/** @type {Job[]} `name` is "<workflow name> / <job name>". `install` jobs need the root dependencies. */
export const JOBS = [
	{
		name: "CI / Lint, typecheck & test",
		install: true,
		appliesTo: web,
		steps: [
			{ name: "Lint", run: "pnpm lint" },
			{ name: "Typecheck", run: "pnpm typecheck" },
			{ name: "Test", run: "pnpm test" },
		],
	},
	{
		name: "CI / Integration tests (PostgreSQL)",
		install: true,
		appliesTo: web,
		steps: [{ name: "Integration tests", run: "pnpm test:integration" }],
	},
	{
		name: "CI / Browser tests (Playwright)",
		install: true,
		appliesTo: web,
		steps: [
			{ name: "Install Chromium", run: "pnpm exec playwright install chromium" },
			{ name: "Dev server check", run: "pnpm test:dev" },
			{
				name: "Browser tests",
				// CI's two workers suit GitHub's small runners; use half this machine's cores.
				run: "pnpm test:e2e --workers=50%",
				env: { NODE_OPTIONS: "--max-old-space-size=4096" },
			},
		],
	},
	{
		name: "iOS CI / Lint, build & test",
		appliesTo: ios,
		steps: [
			{ name: "Check the bundled timezone alias table", run: "cmp ../shared/utils/timezoneAliases.json TimeHex/Timezone/TimezoneAliases.json", cwd: "ios" },
			{ name: "SwiftLint", run: "swiftlint --strict", cwd: "ios" },
			{
				name: "SwiftFormat is the pinned version",
				run: `test "$(swiftformat --version)" = "$(sed -n 's/.*SWIFTFORMAT_VERSION: "\\(.*\\)"/\\1/p' ../.github/workflows/ios-ci.yml)"`,
				cwd: "ios",
			},
			{ name: "SwiftFormat (lint only)", run: "swiftformat --lint .", cwd: "ios" },
			{
				name: "Build & run unit tests",
				run: "xcodebuild -project TimeHex.xcodeproj -scheme TimeHex -destination 'platform=iOS Simulator,name=iPhone 17' -derivedDataPath DerivedData -skip-testing:TimeHexUITests test | xcbeautify",
				cwd: "ios",
			},
		],
	},
];

/**
 * The jobs a change needs. No changed files means the commit is already on
 * main, where every job applies.
 *
 * @param {string[]} files paths relative to the repository root
 * @param {Job[]} [jobs]
 */
export function jobsFor(files, jobs = JOBS) {
	return files.length === 0 ? jobs : jobs.filter((job) => files.some((file) => job.appliesTo(file)));
}
