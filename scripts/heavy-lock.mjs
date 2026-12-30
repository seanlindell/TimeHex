import { execFileSync, spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";

/**
 * `node scripts/heavy-lock.mjs <command> [arguments]` runs a command under the
 * machine's lock for heavy work, so that one browser suite or app build runs at
 * a time however many agents share the machine. See "The heavy-work lock" in
 * CLAUDE.md.
 *
 * The path is the one agents already pass to `lockf` by hand. A command that is
 * started under the lock that way runs straight away: waiting for a lock that
 * its own parent holds would never end.
 */

const LOCK = join(homedir(), ".timehex-hackathon", "heavy.lock");

const command = process.argv.slice(2);
if (command.length === 0) {
	console.error("Usage: node scripts/heavy-lock.mjs <command> [arguments]");
	process.exit(1);
}

const nested = isHeldByParent();
if (!nested) {
	mkdirSync(dirname(LOCK), { recursive: true });
	console.info("Waiting for the machine's heavy-work lock (another run may hold it) ...");
}
const lock = nested ? [] : process.platform === "darwin" ? ["lockf", "-k", LOCK] : ["flock", LOCK];
const [program, ...args] = [...lock, ...command];
const child = spawn(/** @type {string} */ (program), args, { stdio: "inherit" });

// Ctrl-C reaches the command by itself, being in the same process group. Passing
// it on as well would make Playwright quit without stopping its app and database.
process.on("SIGINT", () => {});
for (const signal of ["SIGTERM", "SIGHUP"]) {
	process.on(signal, () => {
		// Everything the command started, or else the lock program that still waits.
		// The lock program itself is left to end after the command: it would die at
		// once and free the lock. An interrupt, as Ctrl-C sends, because that is what
		// makes Playwright clean up.
		const running = descendants(/** @type {number} */ (child.pid));
		for (const pid of nested || running.length === 0 ? [/** @type {number} */ (child.pid), ...running] : running) {
			try {
				process.kill(pid, "SIGINT");
			} catch {
				// Already gone.
			}
		}
	});
}
child.on("error", (error) => {
	console.error(`Could not run ${program}: ${error.message}`);
	process.exit(1);
});
child.on("exit", (code) => process.exit(code ?? 1));

/** Every process on the machine, by its id. */
function processes() {
	return new Map(
		execFileSync("ps", ["-axo", "pid=,ppid=,command="], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
			.split("\n")
			.map((line) => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line))
			.filter((match) => match != null)
			.map(([, pid, parent, line]) => [Number(pid), { parent: Number(parent), line: line ?? "" }]),
	);
}

/** Whether this runs under a `lockf` or `flock` that has the lock, at any depth. */
function isHeldByParent() {
	const all = processes();
	for (let entry = all.get(process.ppid); entry != null; entry = all.get(entry.parent)) {
		if (/^(lockf|flock)$/.test(basename(entry.line.split(" ")[0] ?? "")) && entry.line.includes(` ${LOCK} `)) return true;
	}
	return false;
}

/** @param {number} root @returns {number[]} */
function descendants(root) {
	const all = [...processes()];
	const found = [root];
	for (const pid of found) found.push(...all.filter(([, { parent }]) => parent === pid).map(([child]) => child));
	return found.slice(1);
}
