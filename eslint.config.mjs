// @ts-check
import withNuxt from './.nuxt/eslint.config.mjs'

export default withNuxt(
  // The browser extension (`extension/`) is linted with the app's rules, but
  // its generated types and builds are not.
  {
    ignores: ['extension/.wxt/**', 'extension/.output/**', 'extension/safari/**'],
  },
)
