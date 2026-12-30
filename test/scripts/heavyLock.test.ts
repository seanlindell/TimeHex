import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SCRIPT = resolve(__dirname, "../../scripts/heavy-lock.mjs");
const LOCK_COMMAND = process.platform === "darwin" ? ["lockf", "-k"] : ["flock"];

/** A home directory of the test's own, so that it never waits for the machine's real lock. */
let home: string;

beforeEach(() => {
	home = mkdtempSync(join(tmpdir(), "heavy-lock-"));
});

afterEach(() => {
	rmSync(home, { recursive: true, force: true });
});

function run(...command: string[]) {
	const child = spawn(command[0]!, command.slice(1), { env: { ...process.env, HOME: home }, stdio: "ignore" });
	const exitCode = new Promise<number | null>((done) => child.on("exit", (code) => done(code)));
	return { child, exitCode };
}

const locked = (script: string) => run(process.execPath, SCRIPT, "sh", "-c", script);

describe("the heavy-work lock", () => {
	it("passes on the command's exit code", async () => {
		expect(await locked("exit 7").exitCode).toBe(7);
	});

	it("runs one command at a time", async () => {
		const log = join(home, "log");
		const step = `echo start >> '${log}'; sleep 0.3; echo end >> '${log}'`;

		await Promise.all([locked(step).exitCode, locked(step).exitCode]);

		expect(readFileSync(log, "utf8")).toBe("start\nend\nstart\nend\n");
	});

	it("does not wait for a lock that its own parent holds", async () => {
		mkdirSync(join(home, ".timehex-hackathon"));
		const lock = join(home, ".timehex-hackathon", "heavy.lock");

		const { exitCode } = run(...LOCK_COMMAND, lock, "sh", "-c", `'${process.execPath}' '${SCRIPT}' sh -c 'exit 7'; exit $?`);

		expect(await exitCode).toBe(7);
	});

	it("keeps the lock until everything the command started has stopped", async () => {
		const log = join(home, "log");
		const entries = () => readFileSync(log, { encoding: "utf8", flag: "a+" });
		// Like `nuxt build && playwright test`: the work is a child of the shell, and takes a moment to stop.
		const work = join(home, "work.mjs");
		writeFileSync(work, `
			import { appendFileSync } from "node:fs";
			const log = (entry) => appendFileSync(${JSON.stringify(log)}, entry + "\\n");
			process.on("SIGINT", () => setTimeout(() => { log("stopped"); process.exit(1); }, 200));
			setInterval(() => {}, 1000);
			log("ready");
		`);
		const first = locked(`'${process.execPath}' '${work}' && echo next step >> '${log}'`);
		await expect.poll(entries).toBe("ready\n");
		const second = locked(`echo second run >> '${log}'`);

		first.child.kill("SIGTERM");
		await Promise.all([first.exitCode, second.exitCode]);

		expect(await first.exitCode).not.toBe(0);
		expect(entries()).toBe("ready\nstopped\nsecond run\n");
	});

	it("stops waiting for the lock when it is told to stop", async () => {
		const log = join(home, "log");
		const first = locked(`echo ready > '${log}'; sleep 1`);
		await expect.poll(() => readFileSync(log, { encoding: "utf8", flag: "a+" })).toBe("ready\n");
		const { child, exitCode } = locked(`echo second run >> '${log}'`);
		await new Promise((done) => setTimeout(done, 400));

		child.kill("SIGTERM");

		expect(await exitCode).not.toBe(0);
		await first.exitCode;
		expect(readFileSync(log, "utf8")).toBe("ready\n");
	});
});
