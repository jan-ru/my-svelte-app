# Build, test, lint and CI configuration, and the browser smoke test

Paths: `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `eslint.config.ts`,
`playwright.config.ts`, `e2e/`, `biome.json`, `knip.jsonc`, `.nvmrc`, `.gitattributes`, `vercel.json`,
`typedoc.json`, `scripts/check-no-js.ts`, `src/lib/node-pin.test.ts`, `src/lib/playwright-pin.test.ts`,
`.github/workflows/ci.yml`, `.github/workflows/docs.yml`, `.github/workflows/report.yml`, `features.toml`, and the agent configs `.claude/`,
`.opencode/`, `.pi/` and `opencode.json`.

- **Decision records:** ADR-007 (TypeScript only, as strict as the tools allow), ADR-009 (one Node LTS line, pinned in
  four places). Where the checks run: `docs/workflows.md`.

## Goal

Keep the repository TypeScript only and strictly typed, check it the same way on a laptop and in CI, and make one
required check (`test`) mean that static checks, unit tests and the browser smoke test all passed.

## Decisions

| Question | Decision |
|---|---|
| Which languages | TypeScript only: `.ts` and Svelte `<script lang="ts">`. No `.js`, `.mjs`, `.cjs` or `.jsx`. Scripts run with `node scripts/<name>.ts` (Node 26 strips the types). |
| How strict | `strict` and `noUncheckedIndexedAccess` in `tsconfig.json`; ESLint `strictTypeChecked`. Both must report 0 errors. |
| Formatting | Biome only (`biome.json`); ESLint carries `eslint-config-prettier` and no style rules. |
| Dependencies | knip (`knip.jsonc`, #273): a declared dependency nothing uses, or a used one not declared, fails `static`. Only dependencies are checked, not unused files or exports. |
| Test runner | Vitest, offline, with a coverage floor on `src/lib`. |
| Browser test | Playwright against the production build, not part of `pnpm test`. |
| Node version | One LTS line (26), pinned in four places that a test keeps together. |
| Required check | One job named `test`, which waits for `static`, `unit` and `e2e`. |
| Production deploy | Only from a release tag; `vercel.json` turns off Vercel's deploys of `main`. |
| Package manager | pnpm, as `packageManager` pins; CI runs it through Corepack. |

## TypeScript only (`scripts/check-no-js.ts`)

- `pnpm run check:ts-only` runs `git ls-files` and reports every tracked `.js`, `.mjs`, `.cjs` or `.jsx` file.
- It also reads each tracked `.svelte` file and reports a `<script>` tag without `lang="ts"`.
- It prints each problem as `file: reason`, exits 1 on any, and otherwise prints how many files it checked.
- `tsconfig.json` sets `allowJs` and `checkJs` to false and `erasableSyntaxOnly`, which keeps the code strippable by
  Node. It includes `src`, `scripts`, `e2e` and the root files.
- `allowArbitraryExtensions` lets a generated `*.json` import take its type from a hand-written `*.d.json.ts`.

## Type check and lint

- `pnpm run check` is `svelte-kit sync` and `svelte-check` with `tsconfig.json`.
- `eslint.config.ts` uses `js.configs.recommended`, `typescript-eslint` `strictTypeChecked`, `eslint-plugin-svelte`
  recommended, and `eslint-config-prettier` and eslint-plugin-svelte's `prettier` config, which switch off formatting
  rules. It reads types through `projectService`, with `.svelte` as an extra
  extension.
- `max-statements` is 40, so a longer function is split. `restrict-template-expressions` allows numbers. An unused
  name that starts with `_` is allowed. `svelte/no-navigation-without-resolve` is off, because links come from tested
  helpers.
- Test files (`*.test.ts`, `*.live.ts`) switch off `require-await`, `no-unsafe-assignment`, `no-unsafe-return`,
  `no-non-null-assertion` and `unbound-method`.
- `pnpm run lint:fast` uses an ESLint content cache in `node_modules/.cache/eslint/`; it can miss an error caused by a
  change in another file, so `pnpm run lint` runs before a commit and in CI.
- Biome (`biome.json`, ADR-019): tabs, single quotes in JS and CSS, no trailing commas, width 120. `.svelte` files are
  formatted whole through `html.experimentalFullSupportEnabled` (experimental), with `<script>` and `<style>`
  indented and void elements self-closed. The linter and assists are off. `biome.json` leaves out `package.json`, the
  lockfile, generated data and styles, `static/`, `docs/api/` and all Markdown, and Biome skips git-ignored
  files. Biome is pinned to an exact version. `.gitattributes` keeps text files LF.

## Unit tests (`vitest.config.ts`)

- Vitest runs `src/**/*.test.ts` in the `node` environment, with the Svelte plugin so component tests compile.
- Coverage uses `v8` over `src/lib/**/*.ts`, excluding tests, `nyu.live.ts` and the two `testing/` folders.
- The floor is 95 statements, 85 branches, 95 functions and 95 lines. `pnpm run test:coverage` fails below it.
- The `json-summary` reporter writes `coverage/coverage-summary.json`, which `metrics.json` reads.
- `pnpm run test:changed` adds `--changed` to run only what uncommitted changes affect. `pnpm run check:data` uses a
  separate config (`vitest.live.config.ts`) that fetches the real NYU files.

## Browser smoke test (`playwright.config.ts`, `e2e/smoke.spec.ts`)

- Playwright starts `pnpm run preview` on port 4174 over the production build; run `pnpm run build` first. It uses
  Chromium only, retries once in CI, and forbids `test.only` in CI.
- The web server gets test-only values for Google sign-in, `ALLOWED_EMAILS`, `PAGE_ACCESS` (`e2e@example.test=*`),
  `SESSION_SECRET`, `FMP_API_KEY` and `ISR_BYPASS_TOKEN`. No test calls Google or FMP.
- A test logs in by setting a signed session cookie (`createSession`) and the `__prerender_bypass` cookie. The two
  secrets in `smoke.spec.ts` must equal those in the config.
- `watchErrors` fails a page on any `pageerror` or console error (a CSP block or a failed hydration shows up as one).
  Errors from `/_vercel/` URLs are ignored because those scripts exist only on Vercel.
- `expectAccessible` runs axe with the `wcag2a` and `wcag2aa` tags and fails on `serious` or `critical` violations.
- Every public page (`/`, `/classification`, `/companies`, `/countries`, `/industries`, `/about` and the two `band=2`
  views) must answer 200, show an `h1`, pass axe and raise no error.
- Further tests cover the 404 page, the Google redirect, login and logout, the return path of the Log in link, a
  private-company template, the country tile, the lost bypass cookie, the phone and desktop menu layout, the Home grid
  columns, and the Client flow (open a KvK extract, save into the PDF, reopen, carry to Valuation and Industries).
  Pages are described in their own specs.

## CI (`.github/workflows/ci.yml`, `docs/workflows.md`)

- The workflow runs on a push to `main` and on every pull request. Third-party actions are pinned by commit.
- `static`: the gitleaks action over the pull request's commits (pull requests only), `check`, `lint`, `format:check`,
  `deps`, `check:ts-only`, the feature registry (jan-ru/control-tower's released action, pinned by commit with its date tag, running
  `features.py` on Python 3.14; `untested` in `features.toml` is the ratchet on untested statements) and
  `pnpm audit --prod --audit-level high`. The outcomes of `check` and `lint` are job outputs for `metrics.json`.
- `unit`: `pnpm run test:coverage` with the default, `github-actions` and `json` reporters.
- `e2e`: runs in `mcr.microsoft.com/playwright:v1.65.1-noble` as user 1001, sets up Node 26 over the image's Node,
  builds, and runs `pnpm run test:e2e`. A failure uploads `playwright-report/` and `test-results/` for 7 days.
- `test`: waits for the three (`if: always()`), prints their results and passes only if all three are `success`. The
  `Protect_main` ruleset requires this job name, so it is not renamed; the branch must also be up to date with `main`.
- `lighthouse` reports scores and never blocks. `metrics` builds `metrics.json` on a push to `main` of this
  repository, after `test` and `lighthouse`, whatever their result.
- The Playwright image tag must equal the `@playwright/test` version in `pnpm-lock.yaml`. Dependabot bumps the package
  and not the tag, so `playwright-pin.test.ts` fails until the tag follows.

## Node pin (`.nvmrc`, `package.json`, `src/lib/node-pin.test.ts`)

- `engines.node` is `26.x`, `.nvmrc` is `26`, `@types/node` is `^26`, and every `node-version` in the workflows is 26.
  Vercel reads `engines`.
- `node-pin.test.ts` checks that the major is even, that the four places agree, and that `.github/dependabot.yml`
  ignores `semver-major` updates of `@types/node`.
- Changing the line is one pull request that moves all four together.

## Deploys and docs (`vercel.json`, `typedoc.json`, `docs.yml`)

- `vercel.json` sets the build, install (`--frozen-lockfile`) and dev commands, the `sveltekit` framework, and
  `git.deploymentEnabled.main` to false. A pull request still gets a preview; production comes from `release-assets.yml`.
- `pnpm run docs` runs `svelte-kit sync` and TypeDoc over `src/lib` (`entryPointStrategy: expand`), writing
  `docs/api` (git-ignored). It leaves out tests, `*.live.ts`, `testing/` folders and `*.d.json.ts`.
- `treatWarningsAsErrors` is on, so an exported signature that names an unexported type fails the build unless the type
  is exported or listed in `intentionallyNotExported`. TypeDoc reads `.ts` only, so Svelte components are not covered.
- `docs.yml` builds the reference on a pull request that touches `src/lib/**`, the TypeDoc or TypeScript config, the
  package files or itself, and publishes it to Cloudflare Pages after a release or by hand. It adds `noindex` to the
  pages.

## Feature registry and agent configs

- `features.toml` lists each feature's `code` globs; CI fails on a tracked file no feature owns or on a spec citation
  that does not resolve. This feature owns the files listed above.
- `.claude/settings.json` allows the check, lint, test, format and `gh run watch` commands and enables the Svelte and
  Cloudflare plugins. `.opencode/svelte.json`, `.pi/svelte.json` and `opencode.json` set up the Svelte MCP for those
  tools.

## Testing

- `node-pin.test.ts`, `playwright-pin.test.ts` and `tooling-config.test.ts` are the tests of this feature. They read the
  committed config files; `tooling-config.test.ts` also runs `check-no-js.ts` in a scratch repository and the `test` job's
  shell step.
- `src/lib/overview/quality.test.ts` checks that the coverage floor shown in the overview equals the line floor in
  `vitest.config.ts`.
- `e2e/smoke.spec.ts` is a Playwright suite run by `pnpm run test:e2e`, not by Vitest. `tooling-config.test.ts` checks
  that it lists every public page and what it fails on; whether the pages pass is only known from the e2e run.
- The lint rules themselves and the rest of the workflow files have no test; CI running them is the check.

## Daily report (`report.yml`)

Every day at 05:17 UTC, or by hand, jan-ru/control-tower's shared workflow makes this repository's report on itself: a page
as the run's summary, and a file that goes to the app at `https://report.jrmuller.nl`, behind a login (control-tower
ADR-0050 to ADR-0052). It may read this repository, and uses no secret.

## Out of scope

- The release workflow, the overview PDF, the production probe and the scheduled data checks (`docs/workflows.md`).
- The behaviour of each page; the e2e suite only loads and exercises them.
- Dependabot configuration, except the `@types/node` rule that `node-pin.test.ts` reads.
- Vercel dashboard settings and the repository rulesets.

## Behaviour

Each statement cites the Vitest tests that prove it (jan-ru/control-tower ADR-0016), as `file::describe::test`.

- `check:ts-only` fails on a tracked `.js`, `.mjs`, `.cjs` or `.jsx` file and on a Svelte `<script>` without `lang="ts"`.
  `src/lib/tooling-config.test.ts::check:ts-only::fails on a tracked .js, .mjs, .cjs or .jsx file and on a Svelte script without lang="ts"`
- `pnpm run check` runs svelte-check with `strict` and `noUncheckedIndexedAccess`, and `pnpm run lint` runs ESLint
  `strictTypeChecked` with `max-statements` at 40; both must report 0 errors.
  `src/lib/tooling-config.test.ts::the static checks::type-check with strict and noUncheckedIndexedAccess, and lint with strictTypeChecked and max-statements at 40`
- `pnpm run format:check` runs Biome over every file except those `biome.json` leaves out; its linter is off and `.svelte` files are formatted whole.
  `src/lib/tooling-config.test.ts::the static checks::hold every file to Biome except what biome.json leaves out`
- `pnpm run deps` runs knip with `--dependencies` and fails on a declared dependency nothing uses or a used one not
  declared; `static` runs it. Its only exceptions, each with its reason in `knip.jsonc`, are `@jan-ru/design-tokens`
  (read as files) and `mermaid` (loaded into Chromium by path).
  `src/lib/tooling-config.test.ts::the static checks::fail on a declared dependency nothing uses or a used one not declared, with each exception in knip.jsonc`
- `pnpm run test:coverage` fails when coverage of `src/lib` is below 95 statements, 85 branches, 95 functions or 95
  lines; the overview's coverage floor equals the line floor.
  `src/lib/tooling-config.test.ts::the static checks::fail coverage of src/lib below 95 statements, 85 branches, 95 functions or 95 lines, the floor the overview shows`
- Every public page loads in Chromium with status 200, with no page error or console error, no CSP block and no
  serious or critical axe violation.
  `src/lib/tooling-config.test.ts::the browser tests::load every public page and fail on a status but 200, a page or console error, or a serious axe violation`
- The browser tests log in with a signed session cookie and call neither Google nor FMP.
  `untested`
- The merge gate is the job `test`, which passes only when `static`, `unit` and `e2e` all succeeded.
  `src/lib/tooling-config.test.ts::the merge gate::is the job test, which passes only when static, unit and e2e all succeeded`
- The `static` job runs `check`, `lint`, `format:check`, `check:ts-only`, the feature registry and a production
  dependency audit, and the secret scan on pull requests.
  `src/lib/tooling-config.test.ts::the merge gate::runs check, lint, format, ts-only, the feature registry, the production audit and the secret scan in static`
- The Playwright image tag in `ci.yml` is the `@playwright/test` version that `pnpm-lock.yaml` installs.
  `src/lib/playwright-pin.test.ts::Playwright image pin::finds the installed version and the image in ci.yml`
  `src/lib/playwright-pin.test.ts::Playwright image pin::uses the image of the installed @playwright/test version`
- The pinned Node major is even, so it is an LTS line.
  `src/lib/node-pin.test.ts::Node LTS pin::is an even-numbered major, because only those become LTS`
- `.nvmrc` and `@types/node` have the same major as `engines`.
  `src/lib/node-pin.test.ts::Node LTS pin::is the same major in .nvmrc and in @types/node`
- Every `node-version` in the CI workflows has the same major as `engines`.
  `src/lib/node-pin.test.ts::Node LTS pin::is the same major in every CI workflow`
- Dependabot is told to skip semver-major updates of `@types/node`.
  `src/lib/node-pin.test.ts::Node LTS pin::keeps Dependabot from proposing a newer @types/node major`
- `vercel.json` turns off Vercel's deploys of `main`, so production comes only from a release.
  `src/lib/tooling-config.test.ts::deploys and docs::turn off Vercel's deploys of main`
- `pnpm run docs` fails on any TypeDoc warning.
  `src/lib/tooling-config.test.ts::deploys and docs::fail the API docs on any TypeDoc warning`
- The daily report comes from control-tower's shared workflow, pinned to a commit, daily and by hand, which may only read
  and ask for a signed token.
  `src/lib/tooling-config.test.ts::the daily report::is control-tower's shared workflow, which may only read`
