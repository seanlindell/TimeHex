---
name: work-finder
description: Pick work from the open GitHub issue backlog. Lists every unblocked quick win and recommends two or three bigger, unblocked issues with the highest benefit, scoring how disruptive a bug is, how much a feature gives end users, and how many other issues each one unblocks. Read-only, it changes nothing on GitHub. Use when asked "what should I work on", "find work", "pick issues", or "triage the backlog".
---

# Work finder

Choose what to work on next from the repository's open issues. The result is a
report, not an action: this skill never labels, comments on, assigns or closes
anything on GitHub.

Optional arguments (`$ARGUMENTS`): a label to restrict the search (for
example `backend` or `ios`), and `--count N` to change how many big bets are
recommended (default 3, minimum 2 — a smaller value is raised to 2 and the
report says so).

## Facts about this backlog

- Issues here **outlive their fixes**. A merged PR often does not close the
  issue it came from, and several agents work the repository from parallel
  worktrees at once. An open issue is a claim to verify, not a fact.
- There are **no native "blocked by" links** and no sub-issues. Dependencies
  are prose in the body: "Depends on the billing core issue", "Follow-up to
  #87", "after #N", "requires …". Some issues are titled `Epic: …` and are
  containers for other work.
- Labels in use: `bug`, `enhancement`, `security`, `tech-debt`, `backend`,
  `ios`, `billing`, `documentation`, `good first issue`, `help wanted`.
- `gh` must be run as `/opt/homebrew/bin/gh` and needs
  `dangerouslyDisableSandbox: true` on this machine (`api.github.com` is not
  in the sandbox allowlist). Inside Jean, `mcp__jean__list_github_issues` is an
  alternative source for the open list; it does not give PRs or worktrees.

## 1. Gather (read-only)

```bash
GH=/opt/homebrew/bin/gh
WORK=$(mktemp -d /tmp/work-finder.XXXXXX); echo "WORK=$WORK"   # never a fixed path: other agents run this too
$GH issue list --state open --limit 500 \
  --json number,title,body,labels,createdAt,updatedAt,comments,assignees \
  > "$WORK/issues.json"
$GH pr list --state all --limit 100 \
  --json number,title,state,headRefName,body,mergedAt \
  > "$WORK/prs.json"
git fetch --prune origin        # all branches, not only main: in-flight work lives on new branches
git worktree list
git branch -r | grep -v HEAD
```

Write down the `WORK=` line the block printed. **Shell variables do not
survive between tool calls** — each command usually gets a fresh shell — so
every later block starts by restating both literals:

```bash
GH=/opt/homebrew/bin/gh; WORK=/tmp/work-finder.<the suffix you recorded>
```

Never guess the directory from `ls /tmp/work-finder.*`: another agent's run
may be there at the same time.

Always gather **every** open issue, even when a label argument was given. The
label restricts which issues may appear as quick wins or big bets (step 3);
it must not restrict the list used to resolve dependencies, or a `backend`
issue that depends on an open `billing` issue would look unblocked.

## 2. Derive, per issue

Read every title and body. For each issue write down:

**Type** — `bug`, `feature`, `security`, `tech-debt`, `docs`. Take it from the
labels first; when there is no label, from the text (a symptom described as
wrong behaviour is a bug; a capability that does not exist yet is a feature).

**Effort** — `S`, `M` or `L`, from the scope the body describes:

- `S`: one file or one layer, a config or copy change, a single test — a
  session's work or less.
- `M`: a full repository → service → endpoint slice, a schema change with a
  migration, a new page or form with its browser test.
- `L`: a new subsystem, a third-party provider integration, iOS application
  work, or anything titled `Epic`.

**Dependencies** — scan the body (case-insensitive) for `depends on`,
`blocked by`, `blocked on`, `follow-up to`, `after #`, `requires #`,
`prerequisite`, `once #`, `when #… lands`, and for `#N` references to issues
that are clearly upstream. Resolve each referenced issue's state from the
gathered list. An upstream issue is **satisfied** when it is closed, **or**
when the _Already done_ check below finds it delivered in `origin/main` even
though it is still open — this backlog leaves issues open after their fix
merges, so "open" alone must not block anything. Run the _Already done_ check
on every upstream issue first, then classify its dependents. `part of #N` /
`child of #N` is
**membership**, not a prerequisite: record the parent, but an open Epic never
blocks its own children — they are the work the Epic is waiting for, and they
are scored on their own. Also query GitHub's native links in case they start
being used:

```bash
$GH api graphql --paginate -f query='query($o:String!,$n:String!,$endCursor:String){repository(owner:$o,name:$n){issues(states:OPEN,first:100,after:$endCursor){pageInfo{hasNextPage endCursor} nodes{number blockedBy(first:10){nodes{number state}} parent{number}}}}}' \
  -F o="$($GH repo view --json owner --jq .owner.login)" -F n="$($GH repo view --json name --jq .name)"
```

An issue is **blocked** when any upstream issue is still open, when the body
names an external decision that has not been made (a provider approval, a
legal text, an App Store review), when it documents or tests something another
open issue has yet to build (no dependency phrase needed — read the titles),
or when it is an Epic whose children are the real work. Write the reason down;
it goes in the report.

**Already done or in flight** — before recommending an issue, check:

```bash
GH=/opt/homebrew/bin/gh; WORK=/tmp/work-finder.<suffix>
$GH pr list --state all --search "<number>" --json number,title,state
git log --oneline origin/main -S "<a symbol the fix would add>" | head
# the number as a whole token: "16" must not match issue-116 or 163
{ git worktree list; git branch -r; } | grep -Ei "(^|[^0-9])<number>([^0-9]|$)|<slug>"
```

If a merged PR or `origin/main` already delivers all or part of it, the issue
goes to **Verify first**, with a note saying what is already there; do not
recommend it as work. If a worktree or remote branch carries the number as a
whole token (`issue-16`, `16-fix-x`, `fix/16`), it is in flight elsewhere —
say so and skip it. A raw substring match is wrong: `16` is inside `116`,
`163` and `166`.

**Benefit** — three parts, each 1–5, summed:

| Part               | Scored for               | 5                                                    | 3                                                                                       | 1                                        |
| ------------------ | ------------------------ | ---------------------------------------------------- | --------------------------------------------------------------------------------------- | ---------------------------------------- |
| **D** — Disruption | bug, security, tech-debt | data loss, wrong _stored_ numbers, security hole     | broken but with a workaround; or tech debt that hurts self-hosters or offline use today | cosmetic; or debt with no runtime effect |
| **V** — User value | feature, docs            | most users, every session; or blocks a public launch | a common workflow gets clearly better                                                   | niche or invisible                       |
| **U** — Unblocks   | every type               | five or more open issues depend on it                | three                                                                                   | none                                     |

Every issue gets all three numbers. The axis not scored for its type is `1`
unless the body gives a reason to raise it (a bug whose fix also adds a
capability raises `V`; a feature that closes a security gap raises `D`). So a
`bug`, `security` or `tech-debt` issue has `V = 1` by default and a `feature`
or `docs` issue has `D = 1` by default. `U` counts open issues whose
dependency scan named this one; list them, because the report shows them.

## 3. Select

- Apply the label argument here, if one was given: only issues carrying it
  are candidates below. Blocked and verify-first issues from other labels are
  still reported when a candidate depends on them.
- **Quick wins** — every unblocked, not-already-done issue with effort `S`,
  ordered by benefit descending. All of them, not a sample.
- **Big bets** — the top `N` (default 3, at least 2) unblocked `M`/`L` issues
  by benefit. Tie-break: higher `U`, then older `createdAt`.
- **Blocked / deferred** — everything blocked, with the one-line reason and the
  upstream issue numbers.
- **Verify first** — issues that look already delivered, with what was found.

## 4. Report

Markdown, with every issue number a clickable link
(`[#123](https://github.com/<owner>/<repo>/issues/123)`).

```markdown
## Quick wins (unblocked, effort S)

| Issue | Type | Benefit (D/V/U) | Why now |
| ----- | ---- | --------------- | ------- |

## Big bets (unblocked, effort M/L)

| Issue | Type | Effort | Benefit (D/V/U) | Unblocks | Why now | First step |
| ----- | ---- | ------ | --------------- | -------- | ------- | ---------- |

## Blocked / deferred

| Issue | Blocked by | Reason |
| ----- | ---------- | ------ |

## Verify first (probably already delivered)

| Issue | Evidence |
| ----- | -------- |

## Suggested order

1. …
```

"Why now" is one sentence. "First step" for a big bet is the first concrete
thing to do (the file to open, the service to add, the question to settle).
End with the suggested order and any assumption you made when a body was too
thin to score. If the issue list is empty or `gh` is unavailable, say so
plainly instead of inventing a backlog.
