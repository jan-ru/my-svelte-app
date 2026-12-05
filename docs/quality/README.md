# Quality review

What keeps the code healthy, what CI enforces and what to watch. The block marked *Measured* keeps the hand-taken snapshots up to `2026.11.20`; from the next release on, the figures are measured at each tag and printed on the quality page of the release PDF (`release-assets.yml`); the rest is hand-written.

> **Generated:** 2026-11-20 · **Cadence:** frozen at 2026.11.20; later figures are on the quality page of each release PDF
> **Tool:** none, manually compiled from the repository and CI configuration
> **Scope:** `src/`, `scripts/`, CI; not the generated data in `src/lib/data/`
> **Repo state:** `main` at `358fc2f` (#154)

## Health at a glance

| Area | Headline | Status | Enforced by |
|---|---|:---:|---|
| Types | Strict svelte-check with `noUncheckedIndexedAccess`; no casts on outside data, no `!` in source | 🟢 | `pnpm run check` in CI |
| Lint | typescript-eslint `strictTypeChecked` and eslint-plugin-svelte, 0 errors; no function over 40 statements (`max-statements`) | 🟢 | `pnpm run lint` in CI |
| Formatting | Prettier on code; Markdown, `package.json` and generated files are left alone | 🟢 | `pnpm run format:check` in CI |
| TypeScript only | No `.js`, `.mjs`, `.cjs` or `.jsx` files | 🟢 | `pnpm run check:ts-only` in CI |
| Tests | Coverage floor on `src/lib`: 95% statements, lines and functions, 85% branches | 🟢 | `pnpm run test:coverage` in CI |
| Dependencies | No high or critical advisories in runtime dependencies | 🟢 | `pnpm audit --prod --audit-level=high` in CI |
| Browser | Every page loads in Chromium without page or CSP errors and with no serious axe violations; login and upload work, also with JavaScript off | 🟢 | `pnpm run test:e2e` (Playwright) in CI |
| Public pages | Accessibility, best practices and SEO at least 0.9, performance 0.8 (warning); each page's change against the last release is reported | 🟡 | Lighthouse CI, a non-required job; per page in `lighthouse.json` at each release ([workflows](../workflows.md#lighthouse-by-page)) |
| Live data | The NYU workbooks still resolve every multiple | 🟡 | `check-data.yml`, monthly, not on PRs |
| API docs | TypeDoc builds `src/lib` with warnings as errors | 🟢 | `docs.yml`, on PRs that touch it; deploys at a release tag or by hand |

## Measured

> **Measured 2026-11-20:** 83 Vitest files with 992 tests, plus 32 Playwright tests; 11.2k lines of source (`.ts` and `.svelte`) and 10.3k lines of tests under `src/`; 10 Accepted ADRs (ADR-010 superseded by ADR-011); 6 open issues (#108, #110, #132 to #135). Coverage of `src/lib`: 98.8% statements, 95.6% branches, 98.0% functions, 99.0% lines, above the floor. `pnpm run lint` reports 0 errors, now with ESLint 10 and `max-statements` at 40 (the largest function has 33). `pnpm audit --prod` reports no advisories; the three low `deepmerge` advisories of 2026-11-12 are gone.
>
> The 2026-11-12 snapshot was 81 files with 945 tests, 26 Playwright tests, 10.8k lines of source and 9.8k of tests; counted the same way.
>
> The 2026-11-01 snapshot was 62 files with about 560 tests, 8.5k lines of source, 6.5k of tests, and 3 open issues; counted the same way.

## The TypeScript review (2026-11-01)

A six-point review of the TypeScript, done in #81 and #82 and recorded as [ADR-007](../adr/0007-strict-typescript.md):

1. **Type guards instead of casts.** FMP, Yahoo and URL data are narrowed with `isRecord` and `field` (`coerce.ts`); `as Record<string, unknown>` and `as unknown as` are gone.
2. **Typed JSON.** Each generated file has a `*.d.json.ts`, so importers need no cast; tests check the real files.
3. **Readonly data shapes.** Rows, views and API results use `readonly` properties and arrays; constant tables use `as const`.
4. **typescript-eslint strict and Prettier in CI.** Three rules are tuned in `eslint.config.ts`, each with its reason.
5. **`noUncheckedIndexedAccess`.** Indexed reads are possibly `undefined`; `at()` and `get()` (`src/lib/at.ts`) throw a `RangeError` where the data guarantees the element.
6. **`attempt()`.** One helper replaces the same try/catch in the profile, news, price and peers loaders.

The rules bind new and changed code; existing code is not rewritten only to match them.

## What to watch

- **SheetJS** (`xlsx`) comes from `cdn.sheetjs.com` on purpose: SheetJS stopped publishing to npm after 0.18.5, and the npm copy has known advisories. Dependabot cannot watch it, so `check-sheetjs.yml` does, monthly (#222): it compares the installed version with the newest release tag on git.sheetjs.com and asks GitHub's advisory database about it, and on either finding it opens an issue with the upgrade steps (or comments on the one still open). The repository owner reviews that issue. The lockfile pins the tarball's `integrity` hash, so `pnpm install --frozen-lockfile` refuses a changed download. To run it by hand: `pnpm run check:sheetjs`.
- **Yahoo Finance** goes through the unofficial yahoo-finance2 package and can break without notice. A symbol counts as unknown only when Yahoo's own not-found wording matches (`NOT_FOUND` in `yahoo.ts`); if Yahoo changes that wording, a real not-found shows as "unavailable" until it is updated, which is the safer direction (#33, #138).
- **TypeDoc** supports TypeScript up to 6.0.x, so TypeScript 7 waits for it.
- **Svelte components** are covered by render tests but not by TypeDoc, and there is no DOM test library; behaviour in a browser is covered by the Playwright smoke tests in `e2e/`.
- **Vercel Analytics and Speed Insights** are loaded through their generic entry points in `+layout.svelte`, because their `/sveltekit` entry points import `$app/stores`, which SvelteKit 3 removed. Switch back when they support SvelteKit 3.
- **Playwright** is pinned exactly, and `playwright-core` follows it through `overrides`, so `@axe-core/playwright` uses the same copy.
- **`tar` under `@mapbox/node-pre-gyp`** is lifted to 8.x through `overrides`, outside node-pre-gyp's `^7.4.0` range, because every fix for tar's high-severity advisories is in 8.x. The Vercel adapter's file tracer (`@vercel/nft`) uses node-pre-gyp only to locate binaries; tar is loaded only by node-pre-gyp's install and package commands, which the build never runs. Drop the override when node-pre-gyp moves to tar 8.
- **`minimatch` under TypeDoc** stays at 10.x with two moderate advisories (GHSA-g3hv-75wg-m249, GHSA-c859-jr93-m5j4), the only ones `pnpm audit` reports. The fixes are in 11.x, which removed `matchOne` that TypeDoc 0.28 calls, so an override breaks `pnpm run docs`. Both need attacker-chosen glob patterns; TypeDoc reads only the patterns in `typedoc.json`, at build time. Update when TypeDoc moves to minimatch 11.
