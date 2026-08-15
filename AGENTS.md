# AGENTS.md

This is the agent-neutral entry point for repository guidance. Read and follow
[CLAUDE.md](CLAUDE.md) in full before making changes; its commands,
architecture, layering rules, testing requirements, and platform conventions
apply to every coding agent, not only Claude Code.

Before running the app — a dev server, a production build, or anything needing a
database — read [CLAUDE.md's "Testing and local environments"](CLAUDE.md#testing-and-local-environments)
section and follow it. Several agents share this machine, and that section is
what keeps two of them off the same port and out of the same database. It also
covers cleanup, which is part of finishing the work rather than optional.

Keep this file and `CLAUDE.md` aligned. Put shared project guidance in
`CLAUDE.md` so the two entry points cannot drift into conflicting instructions.
