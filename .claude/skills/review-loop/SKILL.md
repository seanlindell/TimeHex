---
name: review-loop
description: Run after a change is complete. Loops a cross-vendor code review until a pass comes back clean — Codex asks Claude Opus 5, every other agent asks GPT-5.6 Sol — fixes each finding or records a reasoned disagreement, and reports every finding with its disposition. Use when a change is done and ready for review, when asked to "review loop", or to perform CLAUDE.md's pull request review gate.
---

# Review loop

This skill is how the **Pull request review gate** in `CLAUDE.md` is performed.
A model reviewing its own work shares the blind spots that produced it, so the
reviewer always comes from the other vendor, and one pass is rarely enough: on
this repository a change has needed three to seven passes before a pass came
back clean, and each fix tended to open the next question. The loop runs until
a pass has no findings, or only findings you have already disagreed with and
recorded.

Everything below is written to stand alone. Do not skip a step because the
change looks small.

## 0. Preconditions

1. Every intended change is done. Nothing is half-finished "for after the
   review".
2. The checks pass. Run them as `./node_modules/.bin/<tool>` — `pnpm <script>`
   fails inside the sandbox on this machine:

   ```bash
   ./node_modules/.bin/eslint .
   ./node_modules/.bin/nuxt typecheck
   ./node_modules/.bin/vitest run
   ```

   Also run `pnpm test:integration` when the change touches SQL, the schema, a
   migration, a transaction or a multi-table write, and `pnpm test:e2e` when it
   touches a page, a form, the session or how the app boots (both need
   `dangerouslyDisableSandbox: true` here; see `CLAUDE.md`, _Testing and local
   environments_).

3. The work is **committed** on the branch. Every pass reviews committed work
   only, so the diff the reviewer sees is exactly the diff the PR will carry.
4. Fix the base once, and reuse it for every pass:

   ```bash
   git fetch origin main
   BASE=$(git merge-base HEAD origin/main); echo "$BASE"
   ```

   Never pass `--base main`. Local `main` has been several commits behind the
   real base before, and a review against it reports other people's work as
   yours. Never `git reset`/`git restore` against `main` during the loop.

5. Make a scratch directory for this loop's logs and diffs, and start the
   ledger:

   ```bash
   WORK=$(mktemp -d /tmp/review-loop.XXXXXX); echo "$WORK"
   ```

   Several agents run this repository at once from different worktrees, so
   never use a fixed path such as `/tmp/review-loop-pass-1.log`: two loops on
   the same pass number would read each other's diff and log. Record `$WORK`
   in the ledger at `.ai/review-loop.md` (gitignored) together with the
   branch, the base SHA, the reviewer chosen in step 1, and the date. Every
   pass adds to the ledger, and every command below uses `$WORK`.

6. **Shell variables do not survive between tool calls.** Each command an
   agent runs usually gets a fresh shell, so `BASE`, `WORK` and `N` set in one
   block are empty in the next — and an empty `$WORK` silently writes to
   `/pass-1.log`. Start **every** command block below by restating the three
   literal values you recorded in the ledger:

   ```bash
   BASE=<sha from the ledger>; WORK=<directory from the ledger>; N=<pass number>
   ```

## 1. Pick the reviewer by who is running

Decide once; the same reviewer runs every pass of one loop.

| You are                                                   | Reviewer          | How                                     |
| --------------------------------------------------------- | ----------------- | --------------------------------------- |
| **Codex** (OpenAI, any GPT model)                         | **Claude Opus 5** | `claude -p --model claude-opus-5 …`     |
| **Anything else** (Claude Code, Jean/Claude, Sonnet, ...) | **GPT-5.6 Sol**   | `codex review -c model="gpt-5.6-sol" …` |

"Who is running" is the model executing this skill, not the harness. A Claude
model inside Jean is "anything else". If you are unsure which model you are,
you are not Codex.

### 1a. Reviewer: GPT-5.6 Sol (run this when you are not Codex)

`codex` lives at `~/.local/bin/codex` on this machine (fall back to `codex` on
`PATH`, or `/Applications/ChatGPT.app/Contents/Resources/codex`). A pass takes
**10–18 minutes**, longer than the Bash tool's 10-minute cap, and it needs the
sandbox disabled (`dangerouslyDisableSandbox: true`). Run it detached and poll:

```bash
BASE=<sha>; WORK=<dir>; N=1   # restate from the ledger, every block
nohup ~/.local/bin/codex review -c model="gpt-5.6-sol" --base "$BASE" \
  > "$WORK/pass-$N.log" 2>&1 &
echo $! > "$WORK/pass-$N.pid"
```

`codex review` rejects a custom prompt together with `--base` (or `--commit`):
"the argument '--base <BRANCH>' cannot be used with '[PROMPT]'". So this path
uses Codex's built-in review prompt, which already targets correctness
regressions; the review prompt below is for the Claude path only.

Poll every 60–120 seconds, on the **current** pass's files (a `pgrep` for
`codex review` would also match another worktree's run):

```bash
WORK=<dir>; N=1
tail -n 5 "$WORK/pass-$N.log"; kill -0 "$(cat "$WORK/pass-$N.pid")" 2>/dev/null && echo running || echo finished
```

The findings follow the **last** line that is exactly `codex`. Take the last
one, not the first: the log also holds the reviewer's own tool output, which
can contain an earlier `codex` line (for example when it tails a previous
pass's log). This prints only the final block:

```bash
WORK=<dir>; N=1
awk '/^codex$/{buf=""; f=1; next} f{buf=buf $0 "\n"} END{printf "%s", buf}' "$WORK/pass-$N.log"
```

A clean pass reads like "No actionable correctness regressions were
identified." Copy the findings section into the ledger verbatim before
triaging.

### 1b. Reviewer: Claude Opus 5 (run this when you are Codex)

`claude` lives at `~/.local/bin/claude`. Run it non-interactively, read-only,
from the repository root. Two things must be true first, or the command fails
before any review happens:

- **Run it outside Codex's command sandbox** (request escalated / network
  permission for this one command). The sandbox has no outbound access to
  Anthropic; `--permission-mode plan` only restricts the nested Claude agent
  and does nothing for the outer sandbox.
- **`claude` must be logged in, and the model must exist.** Check with
  `claude -p --model claude-opus-5 --output-format text "Reply ok"`. If it
  prints `Not logged in`, stop and ask the user to run `claude /login` — do
  not fall back to reviewing your own work. If it rejects the model
  (`claude-opus-5` unavailable), use `--model opus`, the alias for the newest
  available Opus model, in every pass, and record the model actually used in
  the ledger and the final report.

```bash
BASE=<sha>; WORK=<dir>; N=1; MODEL=claude-opus-5   # restate from the ledger, every block
git diff "$BASE"...HEAD > "$WORK/pass-$N.diff"
claude -p --add-dir "$WORK" --model "$MODEL" --permission-mode plan --output-format text \
  "$(cat .ai/review-prompt.md) The base commit is $BASE. The complete diff is in $WORK/pass-$N.diff; read it, then read any file in the repository you need for context." \
  > "$WORK/pass-$N.log" 2>&1
```

`--permission-mode plan` keeps the reviewer read-only; it must not edit files.
`--add-dir "$WORK"` is required: Claude's file tools only reach the working
directory plus the directories named this way, and `$WORK` is under `/tmp`,
so without it the reviewer cannot open the diff it was told to read. Keep
`--add-dir` **before** another named option, as written: it takes a list of
directories, so a prompt placed right after it is read as one more directory
and Claude exits with "Input must be provided either through stdin or as a
prompt argument".
If the run exceeds the tool timeout, detach it with `nohup … &` the same way as
1a and poll the log.

### The review prompt (Claude path)

Write `.ai/review-prompt.md` once, at the start of the loop, and reuse it for
every pass. It must say, in your own words, that the reviewer should:

- Review the diff for **correctness regressions**: wrong results, data loss,
  broken transactions, ownership/authorization gaps, race conditions, and
  anything that makes a row wrongly look eligible for a delete or a rewrite.
- Check the change against the rules in `CLAUDE.md`: endpoint → service →
  repository layering, `getDb()` not `db`, `transactionManager.run` around
  dependent writes, validation through `shared/utils/catalogValidation.ts`,
  `getClientIp` not `getRequestIP`, tests in `test/` for every service change,
  API docs updated when a shape changed.
- Report each finding with **file:line**, a **severity** (P1 correctness or
  data loss, P2 likely bug, P3 quality), and a **concrete failure scenario**
  (inputs/state → wrong outcome).
- Say explicitly when there are **no findings**. Do not pad a clean pass with
  style remarks.

## 2. Triage every finding — verify first

A review comment is a hypothesis about the code, not a fact about it. Open the
file, trace the path the finding describes, and only then decide:

- **Fix** — the finding is right. Correct it, add or adjust the `test/` spec
  (and `test-integration/` when the answer comes from PostgreSQL), rerun the
  checks from step 0, and commit:

  ```
  Address review pass <N>: <one-line summary of the finding>
  ```

  One commit per finding or per closely related group, so the final report can
  point at the commit that fixed each one.

- **Disagree** — the finding misreads the code, conflicts with a stated project
  requirement, or trades a small problem for a worse one. Do **not** change the
  code. Record the finding verbatim in the ledger together with the reason, in
  enough detail that the user can decide without re-reading the code.

- **Duplicate** — the finding restates one you already fixed or already
  disagreed with. Note it against the earlier entry; no action.

Do not fix and re-review inside one pass; finish triaging the whole pass, land
all fixes, then run the next pass. Do not edit `.env`, take ports 3000/3001, or
touch the shared development database if verification needs a server —
`CLAUDE.md` says how to get your own.

## 3. The ledger

Keep `.ai/review-loop.md` current after every pass. One table per pass:

```markdown
## Pass 2 — 2026-09-17 20:41 — log: /tmp/review-loop.k3Fz9Q/pass-2.log

| #   | Sev | Where                                         | Finding (short)                            | Disposition      | Reason / commit                                                  |
| --- | --- | --------------------------------------------- | ------------------------------------------ | ---------------- | ---------------------------------------------------------------- |
| 2.1 | P1  | app/utils/server/services/EntryService.ts:142 | end < start accepted when the day is split | fixed `a1b2c3d`  | added range check + `test/services/EntryService.test.ts` case    |
| 2.2 | P2  | server/api/entry/create.post.ts:18            | endpoint parses body twice                 | disagree         | second read is the typed view; single parse would widen the type |
| 2.3 | P3  | shared/types/view/EntryView.ts:7              | field order                                | duplicate of 1.4 | —                                                                |
```

Number findings `<pass>.<n>` so a duplicate can point back at the original.

## 4. Loop

After every agreed finding in a pass is fixed, committed and the checks are
green, run the **next pass with the same reviewer and the same `$BASE`**.

Stop when one of these is true:

- a pass returns **no findings**; or
- **every** finding in the pass is a duplicate of an already-recorded
  disagreement — the reviewer is repeating itself, not finding new things; or
- **10 passes** have run. This is a safety cap, not a target. It wins over
  the rule below: if pass 10 still produced findings you fixed, stop anyway,
  and the final report lists those fixes under **"fixed, not re-reviewed"**
  so the user knows they have not been through a reviewer.

If a pass fails to run (tool error, empty output, no findings section), retry
it once; if it fails again, stop the loop and report the failure with the log
path.

Below the cap, never end the loop on a pass that had a finding you fixed —
the fix itself is unreviewed until the next pass.

## 5. Final report

Produce this in your response, and put the same content in the PR description
(or a PR comment when the PR already exists) so the gate is auditable:

1. **Reviewer**: the model, and how it was invoked.
2. **Passes**: how many, and why the loop stopped (clean / only recorded
   disagreements / cap / failure).
3. **All findings**, across every pass, in one table: pass.#, severity,
   file:line, finding, disposition, fixing commit or reason. Every finding the
   reviewer raised appears here — none are dropped.
4. **Disagreements**: one short paragraph each — what the reviewer said, why
   you did not act on it. These are surfaced for the user to decide, not
   closed by you.
5. **Checks rerun** after the last fix, with their result.

Then the change is ready to hand to the user.
