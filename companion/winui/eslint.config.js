import { svelte } from "lint-config/eslint/svelte";

export default svelte({ ignores: ["dist/", "dist-app/", "src-tauri/"] });
