# Changelog

Curated highlights per release, not a per-commit list. Each release section becomes the GitHub release notes word for word; see [RELEASING.md](RELEASING.md). Versions are CalVer `YYYY.0M.0D`, the date the release was cut.

## [Unreleased]

## [2027.01.01] — 2027-01-01

5 merged PRs (#293 to #300). The through-line is **upkeep that runs by itself**: the repository sends a daily report on itself, and security updates of indirect dependencies work again. No page changes.

### Development and operations

- **Daily report** (#293): every morning jan-ru/control-tower's shared workflow makes this repository's report on itself and sends it to an app behind a login. It may only read, and is pinned to control-tower's release 2027.01.01 (#300).
- **pnpm 12** instead of 10 (#295). With pnpm 10, Dependabot's updates of indirect dependencies failed. The version overrides moved from `package.json` to `pnpm-workspace.yaml`. `tar`, `hono`, `glob` and `minimatch` are updated along with it.
- **Effect 4.2.0** instead of 4.1.5 (#294), as in jan-ru/infra and jan-ru/control-tower.
- `AGENTS.md` takes over four more shared rules, on merging, committing, checking and deleting (#299, closes #298).

## [2026.12.29] — 2026-12-29

6 merged PRs (#283 to #290). The through-line is **a newer runtime and an earlier warning**: the app moves to Node 26, and a weekly check notices when a data provider changes its answers.

### Financials

- **Weekly contract check of FMP, Yahoo and Eulerpool** (#285, part of #221): every Monday a workflow calls each provider's models for one ticker and fails when an answer no longer has the shape the app reads, or a key is rejected. A provider's limit, plan or outage is listed and does not fail it. It records only source, model and outcome.
- **Fixtures per provider and model** for FMP and Yahoo (#286, part of #221 and #230). They keep an answer's structure and none of its data. Eulerpool's are not recorded yet.

### Design system

- **Login and Settings** sit on the Horizon grid like the other pages (#284, closes #263). `--blue-80` stays hand-written, because no Horizon token has its role.

### Development and operations

- **Node 26**, the current LTS line, instead of 24, in all four pinned places (#290; ADR-009). Production's functions run on it from this release. The workflows install Corepack themselves, because Node no longer brings it.
- `AGENTS.md` starts with the rules every jan-ru repository shares (#288, closes #287), and jan-ru/control-tower's actions are pinned to its first release (#283).

## [2026.12.18] — 2026-12-18

16 merged PRs (#260 to #281). The through-line is **written down and shared**: every feature has a spec that cites its tests, formatting, tokens and the release overview now come from shared sources, and CI refuses dependencies nobody uses.

### Financials

- FMP's own plan message no longer reaches visitors (#272, closes #264): a plan failure reads "<source> does not provide this for <symbol> on your plan", for FMP, Yahoo and Eulerpool alike.

### Design system

- **The Horizon tokens come from jan-ru/design-tokens** v0.1.1, pinned by git tag, instead of a copy in `design/horizon/` (#278, #279; ADR-020). finance-tools' TUIs take their theme from the same release, so the two can no longer drift.

### Releases

- **A second overview PDF**: each release also carries jan-ru/control-tower's shared release overview, `my-svelte-app-release-overview-<tag>.pdf`, curated in `docs/overview.toml`, beside this repository's own overview, which stays (#281; control-tower ADR-0040 and ADR-0042). A pull request previews both.

### Development and operations

- **Specs for every feature**, written after the fact, in `docs/specs/<feature>.md`; 50 of the 51 statements that had no test now cite one (#261, #266, #268, closes #265). Stale docs were brought in line with the code (#262, #267), and the Node pin rule shortened (#260).
- **Biome formats the repository** instead of Prettier, Svelte files included (#276, #277, closes #275; ADR-019). `git blame` skips the one-time reformat.
- **CI fails on unused or undeclared dependencies** with knip (#280, closes #273).
- The feature registry check runs as control-tower's released action (#274). Dependency updates: the shared release workflow and Vite (#269, #270).

## [2026.12.09] — 2026-12-09

4 merged PRs (#255 to #258). The through-line is **finding your way and keeping watch**: the open client gets its own place in the top bar and a menu on every page, production is probed every day, and every file in the repository now belongs to a feature.

### Valuation

- **Client navigation** (#258, closes #110): people who may use the Client page see **Client** in the top bar. While a client is open in the tab, a **Client menu** sits above the side menu of the Explore pages, Financials, Valuation and the Client page. It shows the client's name, *Not saved yet* when there are unsaved changes, and Overview, Valuation and Industry. Industry opens Industries with the client's industry selected. The menu is drawn in the browser from the tab, or on the Client page from its own address, so it never reaches the cached public copy.
- Specs written after the fact for valuation by multiples, page access and industry classification (#255).

### Development and operations

- **Production probe** (#257, part of #223; ADR-018): once a day a GitHub workflow checks the pages in `probe.config.json` and records only path, status, time and check count. A page that stays down fails the run, so GitHub emails the owner; results are kept for 90 days, and each release sums uptime and response times since the previous one. Each part can be switched off in the config file.
- **Feature registry** (#256; jan-ru/control-tower ADR-0016): `features.toml` gives every tracked file to a feature, and CI fails on a file that has none. Three specs cite the tests that prove each behaviour.

## [2026.12.08] — 2026-12-08

6 merged PRs (#248 to #253). The through-line is **a client kept in its own KvK PDF**: a Dutch client opened from its KvK extract keeps every valuation setting inside that PDF, goes with you between Client, Valuation and Industries in the browser tab, and the server stores none of it.

### Valuation

- **Client files** (#251, #252, #253; ADR-017, part of #110): the new **Client** page (`/financials/client`) opens a KvK extract or a client PDF saved before, read once and never stored. It shows the client's KvK number, SBI activities, Damodaran industry and how it was chosen, figures, peers, multiples and region. **Save client** writes the settings as `valuation.json` inside the client's own PDF, in the browser, and downloads `<name> (valuation).pdf`; opening that file again brings every setting back. A saved file whose extract has another KvK number is refused. For now clients come from unsigned extracts; a signed one has not been tested.
- **Across pages** (#253): the open client is kept in the browser tab. The Valuation page keeps it up to date and links *Back to the client*; on Industries, *Use <industry> for <client>* sets the client's industry and opens Valuation. The Client page marks a change as *Not saved yet*, and *Close client* or logging out clears it. Use for client is shown only to people who may use the Client page, never on the cached public copy. Only whether a file held saved settings is logged (`client_opened`).

### Development and operations

- Scorecard and gitleaks run from jan-ru/.github's shared actions, pinned by commit, so their versions and hashes move in one place (#249).
- The SBOM keeps the npm purl of xlsx, which comes from SheetJS's CDN, so OSV is still asked about it (#248, reverted by #250).

## [2026.12.07] — 2026-12-07

7 merged PRs (#238, #241 to #246). The through-line is **one toolchain and one way to fail**: the project moves from npm to pnpm, the NYU workbook joins the other sources on Effect so its error text no longer reaches the public page, and each release now carries an SBOM, so its advisories stay current after the tag.

### Explore

- The NYU workbook download moves to Effect and the shared HTTP failures, like FMP, Yahoo and Eulerpool (#241, closes #240; ADR-016). A failed download shows a fixed message on the home page's chart instead of the upstream error, which could carry a URL, and its log line says what went wrong without the URL.

### Development and operations

- **pnpm instead of npm** (#238): `pnpm-lock.yaml` replaces `package-lock.json` with the same resolved versions, and every workflow and Vercel installs with pnpm. CI gets pnpm through Corepack, which runs the version `package.json` pins, instead of a third-party action (#242).
- **An SBOM per release** (#246): each release attaches `sbom.cdx.json`, the CycloneDX bill of materials of the tag's lockfile. jan-ru/control-tower checks it against OSV on every collection, so an advisory published after a release still shows against it.
- The docs name jan-ru/control-tower, formerly system-health (#243).
- Dependencies: `@sveltejs/kit` 3.5.0 (#245), `@vercel/speed-insights` 2.1.1 and `actions/setup-node` 7.2.0 (#244).

## [2026.12.05] — 2026-12-05

11 merged PRs (#196, #220, #225 to #229, #231, #232, #234, #235). The through-line is **a valuation that can start from a Dutch company's KvK extract, and logs that say what happened without saying who**: Valuation gains a peer-group screen and a case mode, Find industry takes NACE codes, and every log line is a structured, privacy-safe event.

### Valuation

- **Case mode** (#235, closes #203): upload a KvK extract (PDF) to start a case for a Dutch private company. It is read once and never stored; only the company name, KvK number and SBI activities are kept, never the people on it. Each SBI code is read as SBI 2008 or 2025 (SBI 2008 is converted), the main activity's classes are included and lead through the classification chain to a suggested Damodaran sector; another sector asks for a one-line reason. A summary bar links to each part, the case lives in the URL, and *Download the case* gives a Markdown file for the valuation file.
- **Peer-group screen** (#229, closes #205): once a sector is chosen, a matrix of company counts by sector and its overlapping neighbours against the country set's countries, with a live total of the ticked rows and columns and a warning under 10 companies.

### Explore and Financials

- **Find industry** takes NACE codes as an entry point and shows the classification standards as a diagram, from SBI 2025 to Damodaran (#232, closes #132).
- The three financial data sources are described as providers with standard data models, after OpenBB: one registry says which source offers what, and a source's data is checked against its model's shape (#231, #230).

### Design

- Horizon follow-ups (#234, closes #108): the side menu and content follow the Horizon layout grid, and the side menu stacks on a phone. Status colours and a few blues and greys take Horizon's values; the 13 chart and palette colours become tokens. Follow-ups (theme switcher, themed data fills) are #233.

### Development and operations

- **Structured logging** (#227, #228, part of #223): every log line is a JSON event with a fixed name, the request id and the route; tickers, keys, URLs and addresses are never logged. Each FMP, Yahoo, Eulerpool and NYU call logs its outcome and duration. Where the logs go is still open (#223).
- **Lighthouse by page** (#226, closes #224): each release attaches `lighthouse.json` for every audited page, and the PDF and each PR compare against the previous release.
- A monthly check opens an issue when SheetJS, which Dependabot cannot watch, has a new release or an advisory (#225, closes #222).
- Dependabot checks for version updates on the 1st and 15th of the month instead of weekly; security updates are unaffected (#196).
- `npm audit` goes from 1 high and 3 moderate to 2 moderate (dev dependencies only; the remaining `minimatch` one waits on TypeDoc) (#220).

## [2026.12.04] — 2026-12-04

13 merged PRs (#198, #206 to #214, #216 to #218). The through-line is **pages that lead with the answer, and a merge gate that takes 78 seconds instead of 129**: Find industry, Countries and the Financials headings say what they show up front, Valuation gains a country set, and CI runs its checks side by side.

### Explore

- **Find industry** puts the answer first (#206, closes #202): the Damodaran industries straight after the SBI heading, with share bars, a match confidence ("clear", "mixed" or "weak") and *Compare selected industries* on Multiples. The mapping chain folds into one line. Search ranks exact codes first and shows each result's level. The two directions are tabs; `dir` is a public query parameter.
- **Countries** fits on one screen (#211, closes #201): a lower treemap, tiles coloured by Damodaran region with a legend, one line saying what the percentages are of, and a year after the name of a country whose GDP is 3 or more years older than the newest.
- Treemap tiles on Countries and Industries show their share next to the value, `70 bn · 35%` (#209).

### Financials and Valuation

- The heading names the company, its exchange and ticker, for example *ABN AMRO Bank N.V. (Amsterdam:ABN.AS)* (#212, closes #134).
- The side menu disables, with the reason, the tabs the chosen data source cannot show (#208, closes #135).
- **Valuation** gets a country set (#214, closes #204): a Damodaran region, or countries the analyst picks, with the number of companies in the set. The page says which region the company's country falls in, and that a custom set is counted but not turned into a multiple. The set is in the URL.

### Development

- The merge gate runs as three jobs side by side, `static`, `unit` and `e2e`, with a final `test` job as the required check (#217). The browser tests run in Playwright's container image, so nothing is installed for the browser; a test keeps its tag on the installed Playwright version. The gate went from about 129 to 78 seconds.
- The two slowest unit tests are faster: the company-list check from 1.4 s to 76 ms (#216).
- `npm run lint:fast` (ESLint with a cache, for local use only) and `npm run test:changed` (only the tests affected by uncommitted changes) (#218).
- `npm test` runs `svelte-kit sync` first, so it no longer fails after a fresh `npm install` (#198).
- Svelte 5.60.0 and SvelteKit 3.4.1 (#207). The Cloudflare plugin is enabled for Claude Code in the project (#210).
- The README and `docs/pages.md` list the pages in menu order and describe page access and Settings (#213).

## [2026.11.29] — 2026-11-29

5 merged PRs (#189, #192 to #195). The through-line is **a home page that says what it shows, and a menu from broad to narrow**: the Multiples selection appears as chips with a chart or table view, the menubar starts with Explore, and every sign-in asks which Google account to use.

### Multiples

- The chosen multiples, regions and industries appear as chips above the chart (#194, closes #191), in the cached anonymous view too, so it says what it shows.
- A *Chart | Table* switch shows the same figures as one table per panel, each value with its number of firms. A value from fewer than 10 firms is marked `*`. The chart's *Show data* table shows the number of firms as well. There is no CSV download.
- The choice is `v=table` in the URL (the chart is the default and leaves it out). The switch is two links, so it works without JavaScript. `v` is the home page's only public query parameter: it is in `ISR_ALLOW_QUERY`, so the cache holds a chart and a table copy. The docs say so (#195).

### Navigation and login

- The menubar reads Explore · Multiples · Financials · Valuation, from broad to narrow (#192, closes #190). Multiples stays the home page. About moves to the right beside Log in / Log out, and an admin gets Settings as a gear icon there. The About page's cards follow the same order.
- Sign in with Google shows Google's account chooser every time (`prompt=select_account`, #189), so signing out and in again is visible, and an admin can switch accounts to test someone else's access.

### Development

- `.gitattributes` keeps text files LF in every working copy (#193). On Windows with `core.autocrlf=true`, four tests that read committed files and `prettier --check` failed locally while CI passed. An existing Windows clone needs its files checked out again once.

## [2026.11.27] — 2026-11-27

3 merged PRs (#185 to #187). The through-line is **who may use which page, and an About page that maps the site**: signed-in people now get the pages an admin grants them, edited on an admin-only Settings page, and About is redesigned on Horizon cards.

### Access

- Per-page access (#186, ADR-015, accepted in #187). `ADMIN_EMAILS` (each also on `ALLOWED_EMAILS`) get every page and Settings, and `PAGE_ACCESS` grants pages to everyone else, for example `a@x.test=*; b@y.test=/financials,/countries`. Both are environment variables, so it needs no database and runs the same on Vercel, Cloudflare and a VPS. It fails closed: unset grants no page to anyone but the admins.
- The Settings page (`/settings`, admins only) shows users as rows and pages as columns. It stores nothing: it writes the new `PAGE_ACCESS` value for the admin to set on the host and deploy.
- Hooks check the rules on every request against the route SvelteKit matched, not the raw URL, after a review found that `/%66inancials` would have reached `/financials`. Any route that is neither a page nor About or the login is closed, and a test fails when a new route is unclassified.
- Without a permission, Multiples and Explore show their public view, and Financials and Valuation say the account has no access.

### About

- The About page is redesigned on Horizon cards (#185): the pages as cards grouped Multiples, Explore and Financials, with a "Sign-in required" status on the two behind the login, public and signed-in side by side, and each data source on its own row, Eulerpool included.

## [2026.11.26] — 2026-11-26

19 merged PRs (#160, #164, #166 to #174, #176 to #183). The through-line is **typed failures in the data sources, a release that measures itself, and a login per person**: the three financial sources now run on Effect behind their unchanged promise interfaces, a release's `metrics.json` gains Lighthouse, OpenSSF Scorecard and a secret count, and Sign in with Google replaces the shared password.

### Financials: the data sources on Effect

- Effect v4 was piloted inside the Yahoo source (#168, #171, ADR-012), then extended to FMP (#174) and Eulerpool (#176) (#173, ADR-013, which supersedes ADR-012). Every exported fetcher keeps its promise signature, and the existing tests are the contract and pass unchanged. The failure kinds are part of each function's type, so leaving one unhandled, or passing a raw error on, does not compile.
- The three sources share one set of tagged failures and one boundary to `SourceError` in `http.ts`. FMP and Eulerpool already shared their fetch steps there in plain TypeScript (#172).
- A parser bug no longer reaches the caller as a raw error. It reaches the caller as "<source> is unavailable", and the log `detail` holds only the error's class name, never its text, which can carry a URL or a key.
- Why Effect: an experiment seeded the same mistakes into the plain and the Effect versions of each source. The compiler or lint caught 12 of 23 before the tests with Effect, against 7 of 23 in plain TypeScript. It also found gaps in the existing tests, now closed: FMP's error body against the status, the error's text in the log detail, and a failed Eulerpool currency lookup.
- Cost: the server function is 17,444 KiB, up from 13,732, of which `effect` is about 3.7 MiB, and it loads only on the `/financials` pages. On a preview, their cold start measured 357 to 377 ms against 306 ms for a public page (#177).

### Releases and security

- A release's `metrics.json` again has `performance.lighthouse`, now measured at the tag (#166), and gains `security.scorecard`, the OpenSSF Scorecard result (#167).
- gitleaks scans each pull request's commits in the `test` check, and counts the tree at the tag (#169, system-health ADR-0011). A false positive goes into `.gitleaks.toml` with a description, and output is always redacted.
- `SECURITY.md` says how to report a vulnerability, through GitHub's private reporting (#170).
- The shared release workflow's version is named beside its pinned commit (#164).

### Access

- Sign in with Google replaces the shared password (#180, ADR-014). Only the Google addresses on `ALLOWED_EMAILS` get in, checked again on every request, so one person's access can be withdrawn. The login runs on Web Crypto and `oauth4webapi`, so it works on Vercel, Cloudflare and a Node server alike. Previews have no login. Everyone logs in once more after the release.
- The design was written down first (#179), and ADR-014 was accepted after the first working sign-in (#181).

### Development

- `.env` files stay out of git (#182), and Claude Code runs the read-only checks without asking (#183).
- Prettier 3.10 (#160).

## [2026.11.23] — 2026-11-23

5 merged PRs (#156 to #161, without #160). The through-line is **a release is what runs in production**: each release now carries an overview PDF and `metrics.json` built at its tag, and it is the only way the app and the API reference reach production. This is the first full release; the two before it were pre-releases.

### Releases

- A release tag now deploys production (#161): `release-assets.yml` builds the PDF and `metrics.json` at the tag, calls jan-ru/.github's shared release workflow for a full release ([ADR-0001](https://github.com/jan-ru/.github/blob/main/docs/adr/0001-releases-from-one-shared-workflow.md)), then deploys the app to Vercel and the API reference to Cloudflare Pages. Vercel no longer deploys every merge to `main`, and a tag is `YYYY.0M.0D` only, so a second release waits a day.
- Every release carries `my-svelte-app-overview-<tag>.pdf` (#156): the design at a glance, the decisions grouped by theme, the release history, the quality figures measured at the tag and the roadmap by `lane:*` label. A release PR builds a preview of it. Its links point at the release's own files on GitHub (#159), and the data-flow heading stays with its diagram (#158, #157).

## [2026.11.20] — 2026-11-20

14 merged PRs here (#140 to #154, without #145), plus #7, #9, #10 and #11 of the archived working copy `jan-ru/my-svelte-app-dev`, whose commits came back with #147. The through-line is **one repository, a readable size page and a tighter toolchain**: a one-day detour through a private working copy, undone with its history kept; treemaps that zoom to the small countries and industries; and the dependency and lint updates that piled up meanwhile.

### Countries and Industries

- The treemaps zoom through the ranking (#154). Values span about five orders of magnitude, so the treemap shows one band of similar-sized items at a time (largest at most 25 times the smallest, 5 to 30 items), with the rest as a grey "more" strip on the right that opens the next band, and ◀ Larger / Smaller ▶ above it. Percentages stay shares of the global total, and the "Show data" table lists every item in every band.
- The band is in the URL (`band=2`) and is the one parameter anonymous visitors follow, so zooming works without logging in and without JavaScript, each band cached on its own (ADR-003, dated clarification).

### Repository and delivery

- Development moved to a private working copy that published snapshots to this repository (#7, #9, #10, #11, #146, ADR-010) and came back the same day (#147, ADR-011): this repository is again the only one, with the copy's commits merged in and its pull requests archived. Vercel, Dependabot and the API reference run from here again.
- The API reference is published to Cloudflare Pages at a release tag or by hand (<https://my-svelte-app-docs.pages.dev/>), no longer to GitHub Pages at every merge.
- CI publishes `metrics.json` for `jan-ru/system-health` on every push to `main` (#152).
- Docs: the workflows sorted by stage (#142), the strict required check on `main` (#143), and a shorter README with the detail in `docs/` (#144).

### Toolchain and dependencies

- ESLint 10 with typescript-eslint 8.73 and eslint-plugin-svelte 3.24 (#151). Its new `no-unsafe-class-instance-assignment` rule caught a mistyped test table in `yahoo.test.ts`.
- `max-statements` caps a function at 40 statements (#153); the largest today has 33.
- `actions/setup-node` 7.1.0 (#150), `@playwright/test` 1.65.1 and `@vercel/speed-insights` 2.1.0 (#149), `yahoo-finance2` 4.0.6 (#148), `hono` and `@hono/node-server` (#140, #141).

## [2026.11.12] — 2026-11-12

First release. Everything since the app was rebuilt on SvelteKit 3, from 2026-10-24 to 2026-11-12: 109 merged PRs (#7 to #138), plus the commits of the first day. It is published as a pre-release, because there is no earlier tag to compare it with. The through-line is **from one comparison page to a private valuation tool**: public reference pages that cost almost nothing to serve, and behind the login, a company's financials and a valuation against picked peers, all on one design system.

### Multiples and reference data

- **Home page** compares 1-4 multiples across regions and industries as grouped bar charts, from NYU workbooks read live with a 24 h cache and stale fallback (2026-10-24, ADR-001). Every selection is in the URL (ADR-002).
- **Find industry** maps SBI 2025 codes through NACE, ISIC, NAICS and SIC to the Damodaran industries, both ways (#18). **Companies** lists the companies behind an industry with region, sector, SIC and country filters (#19, #38 to #40) and links them to FMP or Yahoo (#21, #22, #31).
- **Countries and Industries** show each one's share of the global total as a treemap and ranked bars, by company count or GDP (#46 to #57). Inflation and real GDP growth for the selected countries (#92, #98); treemap tiles can be clicked to select again, and the selector's lists are sorted (#93, #94).

### Public site, login and layout

- Public pages are a cached static view for anonymous visitors, interactive after login (#43, #45, ADR-003). One `/login` page serves every "Log in" link and returns the visitor to where they were (#85).
- CAP Tools design tokens and global styles (#35); an Explore menu, a side menu and a footer with sources (#37, #55, #60 to #62). The menubar wraps on a phone instead of scrolling the page sideways (#109). Vercel Web Analytics and Speed Insights (#63, #65).
- The About page follows the README, with an "On this page" side menu (#83, #121).

### Financials (`/financials`)

- Password-protected statements for the last 5 years from FMP (#25, ADR-004), with statement tabs and TTM (#27), company profile and news (#28), and a stock price tab with a one-year chart (#29). A condensed balance sheet (#131).
- Yahoo Finance as a second source, one source per view (#32, #34, ADR-005). Ratios, Estimates, Earnings and Peers tabs (#64). Follow-ups from its review (#123); only Yahoo's own not-found answer becomes a cached empty result, so a transient failure is no longer remembered for a day (#138).
- Eulerpool as a third source, used only when asked for (#99), with its fair value and quality score beside the valuation (#100) and a Supply chain tab marked as a test (#101).
- One registry of tab loaders and one component per view, with render tests (#67, #69, #70). A shared Company side menu on Financials and Valuation (#122).

### Valuation (`/financials/valuation`)

- Values one company with multiples against peers picked by hand and its Damodaran sector, with a football-field chart and manual bands (#75 to #77, ADR-008).
- A private company from an uploaded Excel template, read once and never stored (#78).

### Design system and Horizon

- Horizon theme tokens generated from the Figma exports (#104), with Horizon's shadows and spacing (#105), a grid helper with Home on the grid (#106), the focus colour and width (#113) and the shell tokens for the header bar (#114). Render tests for the grid (#111, #112).
- Shared components replace repeated markup: Icon (#115), Callout for errors, notices and caveats (#125), SegmentedNav for the period and source switches (#126), AppHeader for the menubar (#127), Status and DataTable (#128). Seven more tables moved to DataTable, with the site tested without JavaScript (#137). One global `.sr-only` instead of four copies (#116).

### Quality and housekeeping

- TypeScript only, strict, with a no-JavaScript guard (#20); coverage floor, `npm audit` and Lighthouse CI (#30); CSP and security headers (2026-10-25).
- The six-point TypeScript review: readonly data shapes, typed JSON imports and type guards instead of casts (#81); `noUncheckedIndexedAccess`, the `at()`/`get()` and `attempt()` helpers, typescript-eslint `strictTypeChecked` and Prettier, all in CI (#82, ADR-007).
- Node 24 LTS pinned in one tested place (#59, ADR-009). TypeDoc API reference published to GitHub Pages (#71, #73, #80).
- Second review round (#84): a site error page and `handleError` that logs unexpected errors with a reference; Playwright smoke tests with axe in CI, which found and fixed a Vercel Analytics crash under SvelteKit 3 and link colours below WCAG AA contrast; actions pinned by commit SHA and watched by Dependabot; capped FMP body reads, an early upload size check and bounded in-memory caches; the home and classification pages split into components.
- Refactors: size and valuation modules grouped in folders (#117), data tables split out of the token build and fetcher sets out of financials (#119), link and label logic moved out of three page components (#120), one shared source-failure message (#96).
- Documentation: the design at a glance as a landscape and a data flow (#95, #124), CLAUDE.md slimmed with the `/financials` detail in `docs/financials.md` (#118), AGENTS.md as the single instruction file (#129), and Svelte MCP setup (#130).
- Dependabot updates to the GitHub Actions and Playwright (#86 to #91).
