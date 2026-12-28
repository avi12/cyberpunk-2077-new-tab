import { join } from "node:path";

const REPO_ROOT = join(import.meta.dirname, "..", "..");

export const LOGO_ICO = join(REPO_ROOT, "scripts", "cyberpunk-logo.ico");
export const ICON_DIR = join(REPO_ROOT, "src", "public", "icon");
