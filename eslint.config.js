import { svelte } from "lint-config/eslint/svelte";

export default svelte({
  ignores: [
    ".output/",
    ".wxt/",
    ".fallow/",
    ".svelte-check/",
    ".dev-logs/",
    "reference/",
    "companion/",
    "dev-server/target/",
    "tools/target/"
  ]
});
