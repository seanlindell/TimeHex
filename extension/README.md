# TimeHex browser extension

What it does, and how to work on it, is in
[docs/browser-extension.md](https://github.com/seanlindell/TimeHex/blob/main/docs/browser-extension.md).

## Building the Firefox extension from this source

For reviewers at addons.mozilla.org. The source package holds the
`extension/` folder and the few files it uses from elsewhere in the
[repository](https://github.com/seanlindell/TimeHex). Keep the two folders next
to each other: `extension/` imports from `../shared/`.

**What you need**

- macOS or Linux.
- Node.js, the major version in `.node-version` at the top of the package.
- pnpm, the version named under `packageManager` in `extension/package.json`.
  Corepack, which comes with that Node.js, installs it: `corepack enable`.
- Access to the npm registry. Every dependency is open source and pinned by
  `extension/pnpm-lock.yaml`.

**Build it**, from the top of the package:

```bash
corepack enable
cd extension
pnpm install --frozen-lockfile
pnpm build:firefox
```

The result is in `extension/.output/firefox-mv3/`, and every file in it is
identical to the one in the submitted package. [WXT](https://wxt.dev) runs Vite,
which bundles and minifies the TypeScript and Vue sources. No other step changes
the code.
