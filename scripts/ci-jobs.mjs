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

/** ci.yml's `paths-ignore`: everything except the iOS and Android apps. */
const web = (/** @type {string} */ file) => !file.startsWith("ios/") && !file.startsWith("android/");

/** ios-ci.yml's `paths`: the iOS app, and the browser extension its Safari targets carry. */
const ios = (/** @type {string} */ file) =>
	file.startsWith("ios/")
	|| file === "shared/utils/timezoneAliases.json"
	|| file.startsWith("extension/")
	|| file.startsWith("shared/triggers/")
	|| file === "shared/utils/clockFormat.ts"
	|| file === ".github/workflows/ios-ci.yml";

/** android-ci.yml's `paths`: the Android app, and the timezone table it carries a copy of. */
const android = (/** @type {string} */ file) =>
	file.startsWith("android/")
	|| file === "shared/utils/timezoneAliases.json"
	|| file === ".github/workflows/android-ci.yml";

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
		// Its own package with its own lockfile, so it installs for itself.
		name: "CI / Browser extension",
		appliesTo: web,
		steps: [
			{ name: "Install dependencies", run: "pnpm install --frozen-lockfile", cwd: "extension" },
			{ name: "Typecheck", run: "pnpm typecheck", cwd: "extension" },
			{ name: "Test", run: "pnpm test", cwd: "extension" },
			{ name: "Build", run: "pnpm build", cwd: "extension" },
			{ name: "Check the Firefox source package", run: "pnpm check:sources", cwd: "extension" },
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
			// e2e/extension.spec.ts loads the Chrome build; under CI it fails rather than skips without one.
			{ name: "Build the browser extension", run: "pnpm --dir extension install --frozen-lockfile && pnpm --dir extension build:chrome" },
			{ name: "Install Chromium", run: "pnpm exec playwright install chromium" },
			{ name: "Dev server check", run: "pnpm test:dev" },
			{
				name: "Browser tests",
				run: "pnpm test:e2e",
				env: { NODE_OPTIONS: "--max-old-space-size=4096" },
			},
		],
	},
	{
		name: "iOS CI / Lint, build & test",
		appliesTo: ios,
		steps: [
			{ name: "Check the bundled timezone alias table", run: "cmp ../shared/utils/timezoneAliases.json TimeHex/Timezone/TimezoneAliases.json", cwd: "ios" },
			// The Safari extension targets copy extension/.output/safari-mv3 into their bundles.
			{ name: "Build the Safari extension", run: "pnpm --dir ../extension install --frozen-lockfile && pnpm --dir ../extension build:safari", cwd: "ios" },
			{ name: "SwiftLint", run: "swiftlint --strict", cwd: "ios" },
			{
				name: "SwiftFormat is the pinned version",
				run: `test "$(swiftformat --version)" = "$(sed -n 's/.*SWIFTFORMAT_VERSION: "\\(.*\\)"/\\1/p' ../.github/workflows/ios-ci.yml)"`,
				cwd: "ios",
			},
			{ name: "SwiftFormat (lint only)", run: "swiftformat --lint .", cwd: "ios" },
			{
				// ios-ci.yml adds `-parallel-testing-enabled NO` for GitHub's small runner. Not
				// here: with it Xcode tests in the simulator itself, which may be in use.
				name: "Build & run unit tests",
				run: "xcodebuild -project TimeHex.xcodeproj -scheme TimeHex -destination 'platform=iOS Simulator,name=iPhone 17' -derivedDataPath DerivedData -skip-testing:TimeHexUITests test | xcbeautify",
				cwd: "ios",
			},
			{
				// The Mac app exists only to carry the Safari extension on macOS.
				name: "Build the Mac app",
				run: "xcodebuild -project TimeHex.xcodeproj -scheme TimeHexMac -destination 'platform=macOS' -derivedDataPath DerivedData CODE_SIGNING_ALLOWED=NO build | xcbeautify",
				cwd: "ios",
			},
		],
	},
	{
		// Needs JDK 17 in JAVA_HOME and the Android SDK in ANDROID_HOME, with the platform
		// and build tools android-ci.yml installs (android/README.md).
		name: "Android CI / Lint, build & test",
		appliesTo: android,
		steps: [
			{ name: "Check the bundled timezone alias table", run: "cmp ../shared/utils/timezoneAliases.json app/src/main/assets/timezone_aliases.json", cwd: "android" },
			{ name: "Lint, unit tests & debug build", run: "./gradlew --no-daemon --console=plain lintDebug testDebugUnitTest assembleDebug", cwd: "android" },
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
