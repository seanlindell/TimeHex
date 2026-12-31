# Security policy

## Reporting a vulnerability

Please don't open a public issue or pull request for a vulnerability. Report it
privately instead, in either way:

- **GitHub:** choose _Report a vulnerability_ on the repository's
  [Security tab](https://github.com/seanlindell/TimeHex/security), when it is
  offered.
- **Email:** <timehex@lindellsolutionsllc.com>, with "Security" in the subject.

Say what is affected (the web app, the API, the MCP server, the iOS or Android
app, or the browser extension), the version or commit, the steps to reproduce
it, and what an attacker could do with it.

TimeHex is maintained by one person. You'll get a reply as soon as possible, and
credit when the fix is published if you want it. Please give us a reasonable
time to release a fix before you publish the details. There is no bug bounty.

## Testing

Test against your own instance (the [README](README.md) explains how to run
one), with accounts you made yourself. The [terms](https://timehex.net/terms) of
the hosted service at timehex.net don't allow probing or scanning it.

## Supported versions

Fixes go to the `main` branch. There are no older release branches, so keep a
self-hosted instance up to date.
