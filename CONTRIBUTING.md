# Contributing to TimeHex

Thanks for helping. For anything bigger than a small fix, open an issue first,
so we can agree on the approach before you spend time on it. For a security
problem, follow [SECURITY.md](SECURITY.md) instead.

## Making a change

1. Fork the repository and create a branch from `main`.
2. Set the project up as the [README](README.md#setup) describes. The iOS app,
   the Android app and the browser extension have their own guides:
   [ios/README.md](ios/README.md), [android/README.md](android/README.md) and
   [docs/browser-extension.md](docs/browser-extension.md).
3. Read the parts of [CLAUDE.md](CLAUDE.md) that cover what you're changing. It
   is written for coding agents, but it is also the reference for the
   architecture and conventions. You can skip what it says about the
   maintainer's own machine: `pnpm ci:local`, the heavy-work lock and the review
   gate.
4. Run the checks before you open a pull request:

   ```bash
   pnpm lint
   pnpm typecheck
   pnpm test
   ```

   Also run `pnpm test:integration` if you changed SQL, the schema or a
   migration, and `pnpm test:e2e` if you changed a page or a form.

5. Open a pull request that says what changes for the person using TimeHex, and
   why.

You may use AI tools. You are responsible for what you submit, so read it, test
it and be ready to explain it.

## License and sign-off

Contributions are accepted under the [Apache License 2.0](LICENSE), the same
license as the project. You keep the copyright to your work. There is no
contributor license agreement to sign.

Instead, every commit from an outside contributor needs a sign-off, which certifies the
[Developer Certificate of Origin 1.1](https://developercertificate.org): in
short, that you wrote the change or otherwise have the right to submit it under
this license. Add it with `-s`:

```bash
git commit -s
```

This ends the commit message with your name and email address, which become part
of the public history:

```text
Signed-off-by: Your Name <you@example.com>
```

If you forgot, `git rebase --signoff main` adds it to every commit on your
branch.
