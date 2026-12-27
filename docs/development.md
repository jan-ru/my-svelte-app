# Development

Getting started, scripts, the project layout, the tech stack and the checks CI runs. The rules for contributors and agents are in `AGENTS.md` (`CLAUDE.md` is a symlink to it); the design is in [overview.md](overview.md); what runs in CI, and when, is in [workflows.md](workflows.md).

## Getting started

Prerequisites: [Node.js](https://nodejs.org) 26.x (pinned in `package.json` under `engines`, and in `.nvmrc`, so `nvm use` picks it) and pnpm (`npm install --global corepack@0.37.0`, then `corepack enable`, gives the version pinned in `packageManager` in `package.json`). The project stays on one Node LTS line; moving to the next one means changing `engines`, `.nvmrc`, the CI workflows and `@types/node` together (a test checks they agree).

```sh
git clone https://github.com/jan-ru/my-svelte-app.git
cd my-svelte-app
pnpm install
pnpm run dev
```

The dev server runs at <http://localhost:5173>.

## Scripts

| Command                                       | Description                                                                       |
| --------------------------------------------- | --------------------------------------------------------------------------------- |
| `pnpm run dev`                                 | Start the Vite dev server                                                         |
| `pnpm run build`                               | Create a production build                                                         |
| `pnpm run preview`                             | Preview the production build locally                                              |
| `pnpm test`                                    | Run the unit tests (no network)                                                   |
| `pnpm run test:changed`                        | Run only the tests affected by uncommitted changes; `-- main` for the branch      |
| `pnpm run test:coverage`                       | Run the tests with a coverage report; fails below the floor in `vitest.config.ts` |
| `pnpm run test:e2e`                            | Browser tests with Playwright; run `pnpm run build` first                          |
| `pnpm run check`                               | Type-check the code with svelte-check (strict)                                    |
| `pnpm run lint`                                | ESLint (typescript-eslint strict, eslint-plugin-svelte)                           |
| `pnpm run lint:fast`                           | ESLint, rechecking only changed files; may miss cross-file type errors            |
| `pnpm run format` / `format:check`             | Biome: rewrite the files, or only check them                                      |
| `pnpm run check:ts-only`                       | Fail if the repository contains JavaScript source                                 |
| `pnpm run build:crosswalk` / `build:companies` | Regenerate the data files (see `docs/crosswalk.md`)                               |
| `pnpm run build:tokens`                        | Regenerate the Horizon CSS from design-tokens (see `docs/horizon-tokens.md`)      |
| `pnpm run build:gdp`                           | Regenerate `gdp.json` and `macro.json` from the World Bank (see `docs/size.md`)   |
| `pnpm run check:data`                          | Fetch the real NYU files and confirm every multiple still resolves                |
| `pnpm run check:sources`                       | Call the real FMP, Yahoo and Eulerpool and check each model's shape               |
| `pnpm run docs`                                | Build the TypeDoc reference of `src/lib` into `docs/api` (git-ignored)            |

`pnpm run check:data` also runs monthly in GitHub Actions (`.github/workflows/check-data.yml`); a failed run emails the repo owner. Run it by hand after NYU publishes new data (each January). If NYU renames a column, update the matching entry in `src/lib/catalog.ts`.

`pnpm run check:sources` calls the real FMP, Yahoo and Eulerpool and checks each model's answer; it needs `FMP_API_KEY` and `EULERPOOL_API_KEY` in the environment (a source without its key is skipped; add `RECORD_FIXTURES=1` to rewrite the fixtures in `src/lib/server/providers/fixtures/`) and also runs weekly in GitHub Actions (`check-sources.yml`). See [observability.md](observability.md#source-contract-check).

## Project structure

```
src/
  lib/
    catalog.ts          Multiples, regions, file names
    params.ts           URL parameters
    layout.ts           Reshapes data into chart panels
    chart.ts            Scales and formatting
    crosswalk.ts        SBI 2025 to Damodaran lookup, both directions
    companies.ts        Company list filtering, paging, filter links and the anonymous preview
    source.ts           FMP, Yahoo or Eulerpool: the choice per ticker and period
    source-data.ts      The shapes every source produces (Statement, Profile, NewsItem, PricePoint)
    financials-nav.ts   URL state of /financials (tab, statement, period)
    statements.ts       Builds and formats the statement tables
    company-menu.ts     The Company side menu shared by Financials and Valuation
    yahoo.ts            Capital IQ to Yahoo ticker mapping
    return-path.ts      Allow-list of pages the login may return to
    nav.ts              Explore links and the About sections
    icons.ts            The inline SVG icons
    size/               size.ts (shares of the global total, rest of world, cross cell), treemap.ts (squarified
                        treemap layout), nav.ts (URL state, SIZE_PARAMS), view.ts (view models of the size pages)
    gdp.ts, gdp-match.ts, macro.ts  World Bank GDP and macro data, and country-name matching
    valuation/          Valuation page: valuation.ts (calculation), figures, nav (URL state), template, company, format
    football-field.ts   Model of the football-field chart
    insight.ts          Eulerpool's fair value and quality score: types and formatting
    tokens-build.ts     Turns the Figma exports into CSS (pure); tokens-tables.ts holds its data tables, tokens-source.ts finds the exports
    styles/             Global CSS and the grid helper; generated/ holds the Horizon tokens
    data/               Generated crosswalk.json, companies.json, gdp.json and macro.json
    components/         Charts, tables, menus (SideMenu, SideLayout), Icon and the login prompt
    server/             Workbook download, parsing, cache, comparison; the FMP, Yahoo and Eulerpool clients and
                        parsers; financial-sources.ts and financials.ts (fetcher sets and tab loaders); session and
                        Google sign-in (session.ts, google.ts); access rules (ISR, interactive)
  env.ts                Declares the private environment variables
  hooks.server.ts       Security headers, session and interactive flag, cache header
  routes/
    +page.server.ts     Load function
    +page.svelte        Home page (Multiples)
    (explore)/          Pages with the Explore side menu:
      classification/   SBI 2025 to Damodaran industry lookup
      companies/        Company list with industry, region, sector, SIC and country filters
      countries/        Country size versus global (companies or GDP)
      industries/       Industry and sector size versus global
    financials/         Financial statements behind the login (FMP, Yahoo or Eulerpool)
      valuation/        Valuation versus peers and sector, template download and upload
    login/              The login page and its login and logout actions
    about/              About page with an "On this page" menu
    +layout.*           Menubar with Log in / Log out, passes the interactive flag
e2e/                    Playwright browser tests
scripts/                Builds the generated data (crosswalk, companies, GDP) and the Horizon CSS
docs/                   Overview, pages, configuration, development, workflows, design decisions (adr/), quality review, crosswalk, size, financials and token notes, specs and plans
```

## Tech stack

- [SvelteKit](https://svelte.dev/docs/kit) 3 with [Svelte](https://svelte.dev) 5 (runes)
- [Vite](https://vite.dev) 8 and TypeScript 6
- [Vitest](https://vitest.dev) for tests
- [`@sveltejs/adapter-vercel`](https://svelte.dev/docs/kit/adapter-vercel) for deployment
- [Playwright](https://playwright.dev) for the browser tests (`pnpm run test:e2e`, with axe accessibility checks), [ESLint](https://eslint.org) with typescript-eslint and [Biome](https://biomejs.dev) for lint and format, [TypeDoc](https://typedoc.org) for the API reference (`pnpm run docs`)
- SAP Horizon design tokens, exported from Figma and released by jan-ru/design-tokens (see [pages.md](pages.md#look-and-navigation))
- SheetJS `xlsx` 0.20.3, installed from `https://cdn.sheetjs.com` (the npm registry copy is unmaintained). Dependabot cannot update it; check for new releases now and then.

## Conventions and checks

The code is TypeScript only (`.ts` files and `<script lang="ts">`), type-checked in strict mode. `pnpm run check`, `pnpm run lint`, `pnpm run format:check` and `pnpm run check:ts-only` run in CI. The same rules for contributors and agents are in `AGENTS.md` (`CLAUDE.md` is a symlink to it, for tools that look for that name).

Internal imports use the `#lib/...` subpath alias declared under `imports` in `package.json`, which replaces the old `$lib` alias.

CI also enforces a coverage floor on `src/lib` (`pnpm run test:coverage`), runs the browser tests (`pnpm run test:e2e`: every page must load without page errors, CSP blocks or serious axe violations) and runs `pnpm audit --prod --audit-level=high` on runtime dependencies. A separate, non-required `lighthouse` job audits the public pages (home, classification, companies, countries, industries, about) on the production build with Lighthouse CI (`lighthouserc.json`): accessibility, best practices and SEO must score at least 0.9 for the job to pass, performance at least 0.8 as a warning. The `is-crawlable` audit is skipped (`skipAudits` in `lighthouserc.json`) because `robots.txt` deliberately disallows all crawlers, which would otherwise fail the SEO score.
