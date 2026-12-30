import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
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

	it("stops the command when it is told to stop", async () => {
		const log = join(home, "log");
		const { child, exitCode } = locked(`trap 'echo stopped >> "${log}"; exit 8' TERM; echo ready >> '${log}'; while :; do sleep 0.05; done`);
		await expect.poll(() => readFileSync(log, { encoding: "utf8", flag: "a+" })).toBe("ready\n");

		child.kill("SIGTERM");

		expect(await exitCode).toBe(8);
		expect(readFileSync(log, "utf8")).toBe("ready\nstopped\n");
	});
});
