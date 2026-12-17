# Design: Biome formats the repository instead of Prettier (#275)

- **Class:** Architectural. It adopts a dependency in place of another and records the decision as ADR-019 (Proposed).
- **Basis:** the spike on 2026-12-17, written up on #275, and cap-tools#347 (cap-tools ADR-0010), which made the same
  switch.

## Goal

Biome 2.6.11 replaces Prettier as the formatter. The pages don't change, CI's format check keeps its place, and the
files that are formatted today are the ones that are formatted afterwards.

## Configuration: `biome.json` at the root

| Setting | Value | Matches today |
|---|---|---|
| `root`, `vcs` | `true`; git, `useIgnoreFile: true` | Prettier also skips git-ignored files |
| `files.includes` | `**` minus `package.json`, `pnpm-lock.yaml`, `src/lib/data/**`, `design/**`, `src/lib/styles/generated/**`, `docs/api/**`, `static/**`, `**/*.md` (a folder is written `dir/**`, so Biome also treats a path given to it alone as ignored) | `.prettierignore`; the rest of its lines are git-ignored build output |
| `formatter` | `indentStyle: tab`, `lineWidth: 120` | `useTabs`, `printWidth` |
| `javascript.formatter` | `quoteStyle: single`, `trailingCommas: none` | `singleQuote`, `trailingComma` |
| `css.formatter` | `quoteStyle: single` | Prettier's `singleQuote` applies to CSS too |
| `html` | `experimentalFullSupportEnabled: true`; formatter on, `indentScriptAndStyle: true`, `selfCloseVoidElements: always` | `prettier-plugin-svelte`'s layout and the `<br />` form |
| `linter`, `assist` | off | ESLint stays the linter |

YAML keeps double quotes: Biome's JS quote style doesn't apply to YAML, and none of the 7 YAML files changes.

## Scripts and CI

- `format`: `biome format --write .`; `format:check`: `biome format .`. CI's existing `pnpm run format:check` step in
  `ci.yml` keeps its place in the `static` job, so the required `test` check is unaffected.
- `@biomejs/biome` is pinned exactly (`2.6.11`). Biome's formatting output can change between versions, especially
  under the experimental option, so an update is a deliberate pull request that may reformat files.
- Removed: `prettier`, `prettier-plugin-svelte`, `.prettierrc`, `.prettierignore`.
- Kept: `eslint-config-prettier` and `svelte.configs.prettier` in `eslint.config.ts`. They switch off ESLint's own
  formatting rules, which would otherwise fight the formatter; the names are historical.

## The reformat

- Its own commit, `style: reformat with Biome`. The spike measured 44 `.svelte` files, 7 `.ts` files and
  `src/app.html`, about 580 lines added and 320 removed, layout only.
- Evidence that the pages don't change, kept in the pull request: every changed `.svelte` file compiles (client and
  server) to the same output before and after, apart from whitespace inside re-wrapped paragraph text, which HTML
  collapses; nothing in `src` sets `white-space: pre`.
- After the merge, a follow-up pull request adds the squash commit to `.git-blame-ignore-revs`.

## Tests

- `src/lib/tooling-config.test.ts`, "hold every file to Prettier except what .prettierignore names", imports
  Prettier's `getFileInfo`. It becomes "hold every file to Biome except what biome.json leaves out":
  - `format:check` is `biome format .`;
  - each path `biome.json` excludes is ignored, and `src/lib/at.ts`, `src/routes/+layout.svelte`, `vercel.json` and
    `.github/workflows/ci.yml` are not. Both are asked of Biome itself, by running the pinned binary on each path;
  - Biome's linter and assists are off, and the experimental option is on, so a `.svelte` file is formatted whole.

  The test is changed first and fails against today's Prettier setup.
- `src/routes/shell.test.ts` expects `<div style="display: contents">`, and Biome writes `display: contents;`. The
  expected text follows the formatter.
- The failure is shown on the pull request with a temporary unformatted file, then reverted.

## Documentation

- `docs/specs/tooling.md`: the file list, the formatting row, the Prettier paragraph and the cited statement.
- `AGENTS.md` (`CLAUDE.md` links to it), `docs/development.md`, `docs/workflows.md`, `docs/quality/README.md`,
  `docs/specs/design-tokens.md`, `.gitattributes`'s comment: Biome instead of Prettier.
- `features.toml`: `biome.json` replaces `.prettierrc` and `.prettierignore` in the `tooling` feature.
- ADR-019 "Biome formats the repository", theme `Code` in `ADR_THEMES` once it is accepted. ADR-007 gains a dated
  clarification that formatting is Biome's since ADR-019. Its decision (strict TypeScript) is unchanged, so it isn't
  superseded.
- `CHANGELOG.md` is curated at release time (`RELEASING.md`), so this pull request leaves it alone.
- `docs/overview.md`'s 2026-11-01 history line stays: it is history.

## Out of scope

Biome's linter (ESLint stays); formatting Markdown or `package.json`; other repositories.
