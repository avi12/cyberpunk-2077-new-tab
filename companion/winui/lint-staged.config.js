export default {
  "*": () => "avi12-lint --staged",
  "*.{ts,svelte,js,mjs}": () => "fallow audit --base HEAD"
};
