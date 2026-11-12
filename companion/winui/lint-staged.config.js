export default {
  "*.{ts,svelte,js,mjs}": [
    "oxlint --fix -c .oxlintrc.fix.json",
    "eslint --fix --no-warn-ignored",
    "oxlint",
    () => "fallow audit --base HEAD"
  ],
  "*.{svelte,css}": "stylelint --fix"
};
