# Cyber Journeys on winui-svelte

The Edge companion of the Cyberpunk 2077 new tab as a Node app: tray, native messaging host, profile picker; `docs/parity-matrix.md` lists what the removed C# app did, and `docs/parity-plan.md` what had to stay identical

# Stack

- Bun only (`bun install`, `bun run`, `bun.lock`); Node 24 and later, ESM, TypeScript with `erasableSyntaxOnly` (no `enum`, use `as const` objects), Svelte 5 runes for the picker
- winui-svelte (npm) for the tray, the standalone popup menu and the window; zod for loose data; `node:sqlite` for Edge's database
- Windows only

# Style (Google's TypeScript guide, then these house rules)

- Named exports only, no default exports (a `.svelte` file's own default is the one exception)
- Never write return types (infer them); no `any`, no `@ts-ignore`, no type assertions
- Full words in names, no abbreviations; booleans start with `is`, `has`, `can` or `should` and read positively
- Two or more parameters take one destructured object (a callback whose signature is dictated is exempt)
- Early returns; a compound or comparing condition goes into a named boolean first; no nested try/catch; `for...of` over `.forEach`
- No comments by default: only for a Windows quirk, a required order or a dead end; JSDoc on exported symbols that others call
- A type guard over loose data comes from a module-level zod schema through `createGuard` (`#src/core/shared.ts`) and the value is used in place; `safeParse` only where `.data` or `.error` is read; no `z.custom`
- What the app and the extension say to each other lives once, in the extension's `src/shared/` two folders above `winui/`: import-free, enum-free, no browser or Node APIs; import it only through `#src/core/shared.ts`, never restate it here; a change there is a commit in the parent repository, pushed before a companion release
- A closed set of values is an `as const` object plus its union type; a lone magic number is a named `CONSTANT_CASE`
- No em dashes; Markdown prose has no full stops (end a sentence with a line break, a semicolon or a comma)
- Dependencies of anything that touches the machine (registry, files, pipes, clock, processes) are passed in, so a test uses temp folders and fakes

# Checks

`bun run check`, `bun run lint`, `bun run test`; the pre-commit hook runs the fixers; never skip it

# Safety

Tests and agents never write the real Edge native messaging key, the real `Run` key, `%LOCALAPPDATA%\Cyber Journeys` or Edge's profile folders; never kill a process by name; commits are one logical change each
