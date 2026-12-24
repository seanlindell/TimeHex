import { execFileSync, spawn, spawnSync } from "node:child_process";
import { cpSync, createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

/**
 * `pnpm ci:local [commit]` runs the GitHub workflows' jobs on this machine.
 * See "Running CI" in CLAUDE.md.
 *
 * It tests a commit, not the working tree: a clean checkout of it, merged with
 * origin/main the way GitHub tests a pull request, with none of this
 * checkout's untracked files and none of the shell's variables. Each job's
 * result is posted on the commit as a GitHub status, which its pull request
 * shows. One run at a time per machine: a second one waits.
 */

const HOME = join(homedir(), ".timehex-ci");
const CHECKOUT = join(HOME, "checkout");
const RESULTS = join(HOME, "results");
/** The steps' TMPDIR, where the suites put their throwaway PostgreSQL clusters. */
const TEMPORARY = join(HOME, "tmp");
const KEPT_RESULTS = 20;

/** All that a step sees of the caller's environment, so that no DATABASE_URL or API key reaches the tests. */
const PASSED_ON = [
	"PATH", "HOME", "USER", "LOGNAME", "SHELL", "LANG", "LC_ALL", "PNPM_HOME",
	"DEVELOPER_DIR", "JAVA_HOME", "ANDROID_HOME", "TIMEHEX_TEST_POSTGRES_BIN", "TIMEHEX_TEST_POSTGRES_URL",
];

const { values: options, positionals } = parseArgs({
	allowPositionals: true,
	options: {
		all: { type: "boolean", default: false },
		"no-post": { type: "boolean", default: false },
		locked: { type: "boolean", default: false },
		help: { type: "boolean", short: "h", default: false },
	},
});

if (options.help) {
	console.info(`Usage: pnpm ci:local [commit] [--all] [--no-post]

  commit     what to test, HEAD by default
  --all      run every job, not only the ones the change needs
  --no-post  do not post the results on GitHub`);
	process.exit(0);
}

/** @param {string[]} args */
const git = (...args) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();

/** Stops the step that is running, if there is one. @type {(() => void) | undefined} */
let stopStep;

if (options.locked) await main();
else runLocked();

/** Runs this script again under a lock the system releases however the run ends. */
function runLocked() {
	mkdirSync(HOME, { recursive: true });
	console.info("Waiting for the machine's CI lock (another run may hold it) ...");
	const lock = process.platform === "darwin" ? ["lockf", "-k"] : ["flock"];
	const child = spawn(
		lock[0],
		[...lock.slice(1), join(HOME, "lock"), process.execPath, fileURLToPath(import.meta.url), "--locked", ...process.argv.slice(2)],
		// Its own process group, so that Ctrl-C reaches it only through the handler below.
		{ stdio: ["ignore", "inherit", "inherit"], detached: true },
	);
	for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
		process.on(signal, () => {
			// The run, once it has the lock, or else the lock command that is still waiting.
			const run = Number(spawnSync("pgrep", ["-P", String(child.pid)], { encoding: "utf8" }).stdout);
			process.kill(run || /** @type {number} */ (child.pid), "SIGTERM");
		});
	}
	child.on("error", (error) => {
		console.error(`Could not run ${lock[0]}: ${error.message}`);
		process.exit(1);
	});
	child.on("exit", (code) => process.exit(code ?? 1));
}

async function main() {
	let cancelled = false;
	for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
		process.on(signal, () => {
			cancelled = true;
			stopStep?.();
		});
	}

	git("fetch", "--quiet", "origin", "main");
	const sha = git("rev-parse", "--verify", `${positionals[0] ?? "HEAD"}^{commit}`);
	const main = git("rev-parse", "origin/main");
	const against = `main ${main.slice(0, 8)}`;
	console.info(`Testing ${git("log", "-1", "--format=%h %s", sha)}\n  merged with ${against}`);
	if (positionals[0] == null && git("status", "--porcelain") !== "") {
		console.warn("  WARNING: uncommitted changes are not part of this run");
	}

	const node = readFileSync(join(git("rev-parse", "--show-toplevel"), ".node-version"), "utf8").trim();
	if (process.versions.node.split(".")[0] !== node.split(".")[0]) console.info(`  on Node ${process.versions.node}; GitHub uses ${node}`);

	const posting = !options["no-post"] && isOnGitHub(sha);
	const results = join(RESULTS, `${new Date().toISOString().replace(/[:.]/g, "-")}-${sha.slice(0, 8)}`);
	mkdirSync(results, { recursive: true });

	/** Jobs shown as pending on GitHub, which need a result however the run ends. @type {Set<string>} */
	const unfinished = new Set();

	/** @param {string} job @param {"success" | "failure"} state @param {string} description */
	const report = (job, state, description) => {
		unfinished.delete(job);
		console.info(`${state === "success" ? "PASS" : "FAIL"}  ${job}: ${description}`);
		if (posting) post(sha, `Local ${job}`, state, description);
	};

	let failed = false;
	try {
		cleanUp();
		mkdirSync(TEMPORARY);
		git("clone", "--quiet", "--shared", "--no-checkout", git("rev-parse", "--path-format=absolute", "--git-common-dir"), CHECKOUT);
		git("-C", CHECKOUT, "checkout", "--quiet", "--detach", sha);
		const merge = spawnSync(
			"git",
			["-C", CHECKOUT, "-c", "user.name=Local CI", "-c", "user.email=ci@localhost", "merge", "--quiet", "--no-edit", main],
			{ encoding: "utf8" },
		);
		if (merge.status !== 0) {
			console.error(merge.stdout + merge.stderr);
			report("CI / Merge with main", "failure", `Does not merge with ${against}`);
			process.exitCode = 1;
			return;
		}
		// Posted every time, so that it replaces a failure from an earlier run of this commit.
		report("CI / Merge with main", "success", `Merges with ${against}`);

		const { JOBS, jobsFor } = await import(pathToFileURL(join(CHECKOUT, "scripts/ci-jobs.mjs")).href);
		const files = git("-C", CHECKOUT, "diff", "--name-only", `${main}...${sha}`).split("\n").filter(Boolean);
		const jobs = options.all ? JOBS : jobsFor(files);

		// Replaces the results of an earlier run of this commit, perhaps against an older main.
		for (const job of jobs) {
			unfinished.add(job.name);
			if (posting) post(sha, `Local ${job.name}`, "pending", `Running with ${against}`);
		}

		let installed = null;
		for (const job of jobs) {
			const started = Date.now();
			const steps = job.install && installed == null
				? [{ name: "Install dependencies", run: "pnpm install --frozen-lockfile" }, ...job.steps]
				: job.steps;
			let failure = job.install && installed === false ? "Install dependencies" : null;
			let flaky = 0;

			for (const step of failure == null ? steps : []) {
				const log = join(results, `${`${job.name} - ${step.name}`.replace(/[^\w.-]+/g, "-")}.log`);
				const ok = await runStep(step, log);
				if (cancelled) break;
				if (step.name === "Install dependencies") installed = ok;
				const output = readFileSync(log, "utf8");
				flaky += Number(/^\s*(\d+) flaky$/m.exec(output)?.[1] ?? 0);
				if (!ok) {
					failure = step.name;
					console.error(`\n${output.trimEnd().split("\n").slice(-60).join("\n")}\n\nFull log: ${log}\n`);
					break;
				}
			}
			if (cancelled) break;

			const time = duration(Date.now() - started);
			if (failure != null || flaky > 0) {
				for (const folder of ["playwright-report", "test-results"]) {
					if (existsSync(join(CHECKOUT, folder))) cpSync(join(CHECKOUT, folder), join(results, folder), { recursive: true });
				}
			}
			if (failure != null) {
				failed = true;
				report(job.name, "failure", `${failure} failed after ${time}, with ${against}`);
			} else {
				const retried = flaky > 0 ? `, but ${flaky} flaky (passed on retry)` : "";
				report(job.name, "success", `Passed in ${time}${retried}, with ${against}`);
			}
		}
	} finally {
		if (posting) for (const job of unfinished) post(sha, `Local ${job}`, "error", `Did not finish, with ${against}`);
		cleanUp();
		for (const old of readdirSync(RESULTS).sort().slice(0, -KEPT_RESULTS)) rmSync(join(RESULTS, old), { recursive: true, force: true });
	}

	if (cancelled) console.error("Cancelled before every job had finished.");
	console.info(`Logs: ${results}`);
	if (cancelled || failed) process.exitCode = 1;
}

/**
 * @param {import("./ci-jobs.mjs").Step} step
 * @param {string} log
 * @returns {Promise<boolean>}
 */
function runStep(step, log) {
	const env = Object.fromEntries(PASSED_ON.flatMap((name) => (process.env[name] == null ? [] : [[name, process.env[name]]])));
	const started = Date.now();
	const output = createWriteStream(log);
	return new Promise((done) => {
		const child = spawn("bash", ["-o", "pipefail", "-c", step.run], {
			cwd: join(CHECKOUT, step.cwd ?? "."),
			env: { ...env, TMPDIR: TEMPORARY, CI: "true", ...step.env },
			stdio: ["ignore", "pipe", "pipe"],
			detached: true,
		});
		// An interrupt, because that is what makes Playwright stop its app server
		// and database; whatever is still running later is killed.
		/** @param {NodeJS.Signals} signal */
		const signalAll = (signal) => {
			try {
				process.kill(-(/** @type {number} */ (child.pid)), signal);
			} catch {
				// Already gone.
			}
		};
		/** @type {NodeJS.Timeout | undefined} */
		let forceStop;
		let stopped = false;
		stopStep = () => {
			stopped = true;
			signalAll("SIGINT");
			forceStop ??= setTimeout(() => signalAll("SIGKILL"), 30_000);
		};
		child.stdout.pipe(output, { end: false });
		child.stderr.pipe(output, { end: false });
		child.on("close", (code) => {
			clearTimeout(forceStop);
			stopStep = undefined;
			console.info(`  ${stopped ? "stopped" : code === 0 ? "ok    " : "FAILED"} ${step.name} (${duration(Date.now() - started)})`);
			output.end(() => done(code === 0));
		});
	});
}

/**
 * Removes the checkout and the temporary files, this run's or those of one
 * that was killed, and stops any database left running in them: the
 * integration suite does not stop its own when it is interrupted.
 */
function cleanUp() {
	for (const folder of existsSync(TEMPORARY) ? readdirSync(TEMPORARY) : []) {
		const pidFile = join(TEMPORARY, folder, "data", "postmaster.pid");
		if (!existsSync(pidFile)) continue;
		const pid = readFileSync(pidFile, "utf8").split("\n")[0];
		// The pid may have been reused since a crash, so check what it is running.
		if (spawnSync("ps", ["-o", "command=", "-p", pid], { encoding: "utf8" }).stdout.includes(join(TEMPORARY, folder))) {
			process.kill(Number(pid), "SIGQUIT");
		}
	}
	const removal = { recursive: true, force: true, maxRetries: 5, retryDelay: 200 };
	rmSync(CHECKOUT, removal);
	rmSync(TEMPORARY, removal);
}

/** @param {number} ms */
function duration(ms) {
	const seconds = Math.round(ms / 1000);
	return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

/** @param {string} sha */
function isOnGitHub(sha) {
	const found = spawnSync("gh", ["api", `repos/{owner}/{repo}/commits/${sha}`, "--silent"], { encoding: "utf8" });
	if (found.status === 0) return true;
	console.warn(`  WARNING: results will NOT be posted. Push the commit first and check that gh is signed in. ${(found.stderr ?? found.error?.message ?? "").trim()}`);
	return false;
}

/** @param {string} sha @param {string} context @param {string} state @param {string} description */
function post(sha, context, state, description) {
	const sent = spawnSync(
		"gh",
		["api", "--silent", "-X", "POST", `repos/{owner}/{repo}/statuses/${sha}`, "-f", `context=${context}`, "-f", `state=${state}`, "-f", `description=${description.slice(0, 140)}`],
		{ encoding: "utf8" },
	);
	if (sent.status !== 0) {
		console.error(`Could not post "${context}": ${sent.stderr}`);
		process.exitCode = 1;
	}
}
