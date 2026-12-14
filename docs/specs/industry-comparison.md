# Compare Damodaran industry figures (the home page, `/`)

- **Date:** 2026-12-09
- **Status:** written after the fact; describes the code as it is at release 2026.12.09
- **Issues:** #194 (chips and the chart/table switch), #195 (the public `v` parameter), #106 and #111 (grid and render
  tests), #240 (no upstream text on the page), #223 (logging); the page itself predates the issue tracker
- **Decision record:** ADR-001, ADR-002, ADR-003 (clarified for `v`), ADR-016; first design in
  `2026-10-24-home-page-design.md`

## Goal

Compare the industry multiples that Aswath Damodaran (NYU Stern) publishes, across regions, as bar charts or tables.
A visitor picks up to 4 multiples, 4 regions and 4 industries. The page is public. Anonymous visitors get a cached
default view; signed-in people get the controls. This spec covers the page, its URL, its data source and its caching.
It does not cover the pages that reuse the catalog (Valuation uses the multiples, Industries links here).

## Decisions

| Question | Decision |
|---|---|
| Data source | The NYU `.xls` workbooks, fetched live by the server and kept in memory for 24 hours. No database and no copy in the repository (ADR-001). |
| State | Everything is in the query string and parsed against allow-lists (ADR-002). The server stores no selection. |
| Limits | At most 4 of each: multiples, regions, industries (`MAX_SELECTION`). |
| Layout | Three roles, panels, x axis and colour, each held by one of the three dimensions. Default: panel per multiple, industries on x, regions as colour. |
| Display | A chart (default) or a table. The `v` parameter, `table` or absent. |
| Who may change the view | Only a signed-in, interactive request. An anonymous request may change the display (`v`) and nothing else (ADR-003). |
| Rendering | Server-rendered; hand-written SVG, no chart library. The forms and links work without JavaScript. |
| Failure | A workbook that fails marks only its bars. The page keeps the rest and is not cached. |
| Upstream text | The NYU source never lets a URL or a library's error text reach the page (ADR-016, #240). |

## The data source (`server/nyu.ts`, `server/compare.ts`, `catalog.ts`)

- **Files.** There are 4 families (`vebitda`, `pe`, `pbv`, `ps`) and 8 regions, so 32 workbooks. `workbookName` and
  `workbookUrl` build the name and the address on `pages.stern.nyu.edu`. The US files are named `vebitda`, `pedata`,
  `pbvdata` and `psdata`; every other region is the family plus the region's suffix (`peEurope`, `vebitdaemerg`). An
  unknown region throws.
- **Download.** `fetchWorkbook` is an Effect program on the shared failures of `http.ts` (ADR-016). It has a 10 s
  timeout and a 5 MB limit, judged by the declared length and then by the bytes that arrive. A status that is not a
  success fails as `NYU returned <status>`. A fetch or parse failure becomes a `SourceError` with a fixed message and
  only a class name or a status in `detail`.
- **Parsing (`parseWorkbook`).** It reads the sheet `Industry Averages`, finds the header row by its first cell
  `Industry Name` (its row number varies), reads the `Date updated:` serial as an ISO date, and carries a header group
  across the columns it spans (the `vebitda` files have a group row such as `Only positive EBITDA firms`). `NA` and
  blank cells are `null`. The aggregate row `Grand Total` is renamed `Total Market`.
- **Picking a column (`pickColumn`).** Header text is whitespace-normalised and compared from the third column on, in
  the group the multiple names, if any. It returns industry to `{ value, firms }`. A missing column throws
  `MissingColumnError` naming the column. The monthly `check:data` run catches NYU renaming one.
- **Cache.** `loadWorkbook` wraps `fetchWorkbook` in `createCache` with a 24 hour TTL, logs every lookup
  (`cache_lookup`) and every download (`source_call`). Concurrent callers share one download. If a refresh fails and a
  stale copy exists, the stale copy is served and the refresh is not tried again for 10 minutes. With no copy, the
  failure is remembered for 60 seconds. Each serverless instance has its own cache.
- **Comparison (`getComparison`).** It works out the distinct (family, region) pairs for the selection, loads them in
  parallel, and builds `cells[multiple][region][industry]`. An industry a workbook lacks gets `{ null, null }`. A pair
  that failed has no cells and an entry in `errors['<multiple>:<region>']`. `updated` is the latest `Date updated`.
- **Error text.** The error shown is `Data unavailable: ` plus a `SourceError`'s message or a missing column's name. Any
  other error shows `the NYU file could not be loaded`. The real error goes to the log as `nyu_load_failed`.
- **Industry list.** `getIndustries` reads the names from the US P/E workbook (all workbooks use the same names).

## Parameters and URL (`params.ts`)

| Key | Meaning | Rule |
|---|---|---|
| `m` | multiples | ids from the catalog; repeated |
| `r` | regions | ids from the catalog; repeated |
| `i` | industries | names, each at most 100 characters and, when the list is known, on the NYU list; repeated |
| `p`, `x`, `c` | the role of each dimension | `multiples`, `regions` or `industries` |
| `v` | display | `table`, anything else is the chart |

- **Lists.** An absent key gives the default. Duplicates and empty values are dropped, unknown values are dropped, and
  the list is cut to 4. A key whose values are all unknown gives the default. A key present with only empty values is a
  cleared list, which the page shows as "Pick at least one multiple, region and industry."
- **Defaults.** EV/EBITDA and P/E (trailing); US and Europe; Software (System & Application), Retail (General) and
  Total Market.
- **Layout.** `readLayout` makes the three roles a permutation: a role used twice or not known is filled from the
  dimensions left over, in the default order. `applyRole` swaps with the role that already holds the chosen dimension;
  the page runs it in the browser so the three selects stay a permutation. `toSearchParams` writes a view back,
  an empty list as an empty parameter.
- **Display links.** `displayHref` keeps the rest of the query, sets `v=table` for the table and leaves `v` out for the
  chart. The chart link with an empty query is `?`.
- **Cached route.** All of `m r i p x c v` are in `ISR_ALLOW_QUERY` (`server/access.ts`); Vercel drops any other
  parameter, even for a signed-in request.

## The catalog of multiples (`catalog.ts`)

- Nine multiples: EV/EBITDA and EV/EBIT (family `vebitda`, group `Only positive EBITDA firms`); P/E trailing, forward
  and current (`pe`); P/B and EV/Invested Capital (`pbv`); P/S and EV/Sales (`ps`).
- Eight regions: US, Europe, Global, Japan, India, China, Emerging Markets, and Australia, NZ and Canada.
- Each multiple names its sheet column (`Trailing PE`, `EV/ Invested Capital`, `Price/Sales`, and so on). One
  workbook serves every multiple of its family, so a selection loads at most 16 files.
- The same `MULTIPLES` list feeds the Valuation page.

## Layout and panels (`layout.ts`, `+page.svelte`, components)

- **Model.** `buildLayout(selection, layout, comparison)` returns the legend (`series`) and one `PanelModel` per item
  of the panel dimension, with the x dimension as `categories`, the colour dimension as `series`, and
  `bars[category][series]` as `{ value, firms, error? }`. A bar whose multiple and region failed carries the error and no
  value. A missing cell is `null`.
- **Page.** The heading, the source link with the update date, then for an interactive request a `GET` form: the
  industry picker (a searchable list with chips, with a link to `/classification`), region and multiple check groups,
  and a collapsed "Chart options" with the three role selects. Any change submits the form, except typing in the
  industry search. The form keeps `v=table` in a hidden field. An anonymous visitor sees a login prompt instead of the
  form.
- **Selection.** Under the form the chosen multiples, regions and industries are shown as chips (`SelectionChips`), an
  empty group left out. A line lists the industries; for an interactive request each links to `/companies`.
- **Panels.** `PanelGrid` puts each panel on the Horizon grid (full width on a phone, half from L); a lone panel is
  capped in width. Each chart gets its own id prefix so SVG ids do not clash.
- **Colours.** `PALETTE` is four CSS tokens (`--chart-1` to `--chart-4`), one per series position.

## Chart and table (`chart.ts`, `GroupedBarChart`, `PanelTable`, `ChartPanel`, `DisplaySwitch`)

- **Chart.** One grouped bar chart per panel, with ticks from `niceTicks` (the range always includes 0), values from
  `formatMultiple` (one decimal and `x`, `n/a` for null). A bar from fewer than `LOW_FIRMS_THRESHOLD` (10) firms is
  hatched, and a footnote says so.
- **Show data.** In the chart display each panel has a "Show data" disclosure holding the same table.
- **Table.** In the table display each panel is only its table: categories as rows, series as columns, each value with
  its number of firms. A value from fewer than 10 firms carries `*`. A failed cell reads `unavailable` and has the
  error as its title.
- **Switch.** `DisplaySwitch` is two links (Chart, Table), so it works without JavaScript and each choice is a URL.
  The current one has `aria-current`. The legend shows only in the chart display.
- **Messages.** Below the panels a footnote lists each distinct error as `Some data is unavailable: ...` (a status
  region). When the NYU list could not be loaded the page shows an error callout with a "Try again" link instead of
  the panels.
- `priceTicks` and `monthTicks` in `chart.ts` belong to the stock price chart, not to this page.

## Caching and the anonymous view (`+page.server.ts`)

- **Route config.** `maxDuration: 30` and `isrConfig(process.env.ISR_BYPASS_TOKEN)`: ISR for a day when a usable
  token exists, otherwise no ISR.
- **The query.** The loader reads it only through `pageParams(locals.interactive, url, [DISPLAY_PARAM])`. An
  interactive request gets the whole query. An anonymous request gets only `v`, whose two values are both views anyone
  may have, and `v` is part of the cache key. So the default selection is cached, once for the chart and once for the
  table, whoever asked first.
- **Selection.** `parseParams` is given the NYU industry list, so unknown industries are dropped before the cap. The
  default industries are then filtered against the list too.
- **Headers.** A complete result is `public, s-maxage=86400, stale-while-revalidate=86400`. A result with any failed
  workbook, a failed industry list, or an empty selection is `no-store`. For an interactive request, and when there is
  no usable token, `hooks.server.ts` replaces the header with `private, no-store`. A revalidation request always gets
  the anonymous view.
- **Freshness.** A January update reaches the public page in about two days (24 h in memory plus 24 h ISR).
- **Returned data.** `view`, `display`, `industries`, `loadError`, `model` and `updated`. With a load error or an empty
  selection `model` is `null`.

## Error handling

- **One workbook fails.** Its bars are `unavailable` with `Data unavailable: <safe message>`; the other panels and
  bars show. The result is not cached, so the next request tries again (after the 60 s failure memory).
- **A stale copy exists.** A failed refresh serves the stale workbook and logs `cache_stale_served`.
- **The industry list fails.** The page shows "The NYU data could not be loaded right now." and a link to retry. Nothing
  is cached.
- **A column is missing.** The message names the column and its group; `check:data` is the early warning.
- **Logs.** `nyu_load_failed` carries the part, family, region and the failure's kind and detail, never the URL or
  the error text.

## Testing

- Unit tests with no network: `params.test.ts`, `catalog.test.ts`, `layout.test.ts`, `chart.test.ts`, and
  `server/nyu.test.ts`, `nyu-effect.test.ts`, `compare.test.ts`, `compare-load.test.ts` (the last uses fixture
  workbooks built with SheetJS) and `server/cache.test.ts`.
- `routes/page.server.test.ts` runs the loader against a mocked `compare`, and renders the page from what it returns.
- The components are rendered to a string in `components/site-views.test.ts`.
- `e2e/smoke.spec.ts` loads `/` in Chromium and fails on page errors, CSP blocks and serious axe violations.
- `pnpm run check:data` (`vitest.live.config.ts`, `server/nyu.live.ts`) fetches the real files and checks that every
  multiple resolves in every region, with at least 20 numeric values and a `Total Market` row, and that the default
  industries exist. `check-data.yml` runs it on the first of each month and mails the owner on failure.

## Out of scope

- A database, or committing the parsed data (ADR-001).
- A phone layout beyond the grid's stacking.
- Other Damodaran datasets (margins, growth, betas).
- Valuation by multiples and company lists, which use this catalog (`/financials/valuation`, `/companies`).
- Sharing a selection across a cache: filters and selections stay behind the login (ADR-003).

## Behaviour

Each statement cites the Vitest tests that prove it (jan-ru/control-tower ADR-0016), as `file::describe::test`.

- A selection holds valid ids only, without duplicates and at most 4 per list; an unknown or empty value is dropped,
  and a key with only unknown values falls back to the default.
  `src/lib/params.test.ts::parseParams::uses the defaults when there are no params`
  `src/lib/params.test.ts::parseParams::keeps valid ids and drops unknown ones`
  `src/lib/params.test.ts::parseParams::removes duplicates and keeps at most 4`
  `src/lib/params.test.ts::parseParams::treats a param with only unknown values as absent`
- A key present with only empty values is a cleared list, and `toSearchParams` writes it back so it stays cleared.
  `src/lib/params.test.ts::parseParams::treats an empty param as a cleared list`
  `src/lib/params.test.ts::toSearchParams::writes an empty list as an empty param so it stays cleared`
  `src/lib/params.test.ts::toSearchParams::round-trips a view`
- Industries are matched against the NYU list before the cap of 4, and free-text names are accepted without it.
  `src/lib/params.test.ts::parseParams::filters industries by the known list before capping at 4`
  `src/lib/params.test.ts::parseParams::accepts free-text industry names and removes duplicates`
- The three layout roles are always a permutation of panels, x and colour; a repeated or unknown role is filled from
  the dimensions left over, and `applyRole` swaps with the role that held the chosen dimension.
  `src/lib/params.test.ts::parseParams::normalises repeated roles to a valid permutation`
  `src/lib/params.test.ts::parseParams::fills unknown roles from the leftover dimensions and defaults when absent`
  `src/lib/params.test.ts::applyRole::swaps with the role that already uses the chosen dimension`
  `src/lib/params.test.ts::applyRole::changes nothing when the dimension is already assigned to that role`
- The display is the chart unless the query says `v=table`; its links keep the rest of the query and leave the default
  out; `v` is in `ISR_ALLOW_QUERY`.
  `src/lib/params.test.ts::the display::is the chart unless the query asks for the table`
  `src/lib/params.test.ts::the display::links keep the rest of the query and leave the default out`
  `src/lib/params.test.ts::the display::reaches a cached route: Vercel drops parameters not in ISR_ALLOW_QUERY`
- The catalog has 9 multiples and 8 regions with unique ids, a limit of 4, and 32 distinct workbook names; the US
  workbooks are named apart and an unknown region is rejected.
  `src/lib/catalog.test.ts::catalog::limits every dimension to 4`
  `src/lib/catalog.test.ts::catalog::defines 9 multiples and 8 regions with unique ids`
  `src/lib/catalog.test.ts::catalog::names the US workbooks specially`
  `src/lib/catalog.test.ts::catalog::names regional workbooks as family plus suffix`
  `src/lib/catalog.test.ts::catalog::produces 32 distinct workbook names`
  `src/lib/catalog.test.ts::catalog::rejects an unknown region`
- A workbook is read by its header row wherever it sits, with `NA` as null, `Grand Total` as `Total Market`, the update
  date as ISO, and the header group carried across the columns it spans; a missing sheet or header row is an error.
  `src/lib/server/nyu.test.ts::parseWorkbook::reads industries, firm counts and numeric values`
  `src/lib/server/nyu.test.ts::parseWorkbook::turns NA and blank cells into null`
  `src/lib/server/nyu.test.ts::parseWorkbook::aliases Grand Total to Total Market`
  `src/lib/server/nyu.test.ts::parseWorkbook::converts the Excel date serial to an ISO date`
  `src/lib/server/nyu.test.ts::parseWorkbook::finds the header row wherever it is`
  `src/lib/server/nyu.test.ts::parseWorkbook::carries each header group across the columns it spans`
  `src/lib/server/nyu.test.ts::parseWorkbook::throws when the data sheet is missing`
  `src/lib/server/nyu.test.ts::parseWorkbook::throws when the header row is missing`
- A column is picked by its normalised header text and group; the firm count is kept when the value is `NA`, and a
  missing column throws `MissingColumnError` naming it.
  `src/lib/server/nyu.test.ts::pickColumn::uses the requested group`
  `src/lib/server/nyu.test.ts::pickColumn::ignores spacing differences in header text`
  `src/lib/server/nyu.test.ts::pickColumn::keeps the firm count when the value is NA`
  `src/lib/server/nyu.test.ts::pickColumn::throws MissingColumnError naming the column`
- A download fails with a `SourceError` whose message is fixed, naming a status or a class name and never the URL or
  upstream text, and a file over 5 MB is rejected with or without a declared length.
  `src/lib/server/nyu.test.ts::fetchWorkbook::downloads and parses the right file`
  `src/lib/server/nyu.test.ts::fetchWorkbook::rejects on a non-200 response and says which status`
  `src/lib/server/nyu.test.ts::fetchWorkbook::rejects with a SourceError that names the status and never the URL (#240)`
  `src/lib/server/nyu.test.ts::fetchWorkbook::says NYU could not be reached, with the class name only, when the fetch fails`
  `src/lib/server/nyu.test.ts::fetchWorkbook::says the data is unavailable when the file is not a workbook with the expected sheet`
  `src/lib/server/nyu.test.ts::fetchWorkbook::rejects a file whose declared size is over the limit`
  `src/lib/server/nyu.test.ts::fetchWorkbook::rejects a body over the limit even without a content-length header`
  `src/lib/server/nyu-effect.test.ts::fetchWorkbook on Effect::turns a parser bug that carries a URL into "unavailable", with the class name only (M9)`
  `src/lib/server/nyu-effect.test.ts::fetchWorkbook on Effect::says the response could not be read when the body breaks off, without the reason’s text`
- A comparison loads each family and region once, fills a cell for every multiple, region and industry, gives an empty
  cell for an industry a workbook lacks, and takes the latest update date.
  `src/lib/server/compare.test.ts::getComparison::maps each multiple, region and industry to a cell`
  `src/lib/server/compare.test.ts::getComparison::loads each family and region only once`
  `src/lib/server/compare.test.ts::getComparison::gives an empty cell for an industry the workbook lacks`
  `src/lib/server/compare.test.ts::getIndustries::lists the industries of the US P/E workbook`
- A failed workbook or a missing column is reported for its multiple and region only, the other cells stay, and an
  error that is not a `SourceError` is never shown as text.
  `src/lib/server/compare.test.ts::getComparison::reports a failed workbook without losing the others`
  `src/lib/server/compare.test.ts::getComparison::never shows the text of an error that is not a SourceError, which can carry a URL (#240)`
  `src/lib/server/compare.test.ts::getComparison::reports a missing column`
- Workbooks are cached for 24 hours with their downloads and lookups logged; a failed refresh serves the stale copy and
  backs off, and with no copy the failure is remembered briefly and then retried.
  `src/lib/server/cache.test.ts::createCache::reuses a value until it expires`
  `src/lib/server/cache.test.ts::createCache::shares one load between concurrent callers`
  `src/lib/server/cache.test.ts::createCache::serves the stale value when a refresh fails`
  `src/lib/server/cache.test.ts::createCache::backs off for RETRY_MS after a failed refresh`
  `src/lib/server/cache.test.ts::createCache::rejects when there is nothing to fall back on, then retries after the failure expires`
  `src/lib/server/compare-load.test.ts::loadWorkbook events::logs the download of a workbook as a source_call, and a second lookup as a hit`
  `src/lib/server/compare-load.test.ts::loadWorkbook events::logs a failed download with the class of the error, never its text`
  `src/lib/server/compare-load.test.ts::loadWorkbook events::logs a real download failure with its status as detail, and no URL (#240)`
- A layout makes one panel per item of the panel dimension, with the x dimension as categories and the colour dimension
  as series, follows a pivot, and marks the bars whose multiple and region failed.
  `src/lib/layout.test.ts::buildLayout::makes a panel per multiple, industries on x, regions as colours`
  `src/lib/layout.test.ts::buildLayout::follows a pivoted layout`
  `src/lib/layout.test.ts::buildLayout::marks bars whose multiple and region failed to load`
- Values are written with one decimal and `x` (`n/a` when missing), chart ticks always include 0, and a bar from fewer
  than 10 firms is a low-sample bar with a fixed four-colour palette.
  `src/lib/chart.test.ts::formatMultiple::formats with one decimal and an x`
  `src/lib/chart.test.ts::formatMultiple::shows n/a for missing values`
  `src/lib/chart.test.ts::niceTicks::always includes zero`
  `src/lib/chart.test.ts::niceTicks::returns a usable range when everything is zero`
  `src/lib/chart.test.ts::constants::has a colour for each of the 4 series and a small-sample threshold of 10`
- A panel is drawn as a chart with its figures under "Show data", or as a table alone; in both an unavailable cell is
  marked, and in the table a value from fewer than 10 firms carries `*`.
  `src/lib/components/site-views.test.ts::ChartPanel::renders the chart and a data table with unavailable cells marked`
  `src/lib/components/site-views.test.ts::ChartPanel::shows only the table, without the chart, as a table`
- The display switch is two links that keep the query and mark the current display; the selection chips leave an empty
  group out.
  `src/lib/components/site-views.test.ts::DisplaySwitch::links both displays, keeps the query and marks the current one`
  `src/lib/components/site-views.test.ts::SelectionChips::writes each group with its chips and leaves out an empty group`
- The panels sit on the Horizon grid, a lone panel is marked single, and each chart has its own id prefix.
  `src/lib/components/site-views.test.ts::PanelGrid::puts each panel in a wrapper that spans the whole grid on a phone and half of it from L`
  `src/lib/components/site-views.test.ts::PanelGrid::marks a lone panel as single, which caps its width`
  `src/lib/components/site-views.test.ts::PanelGrid::gives each chart its own id prefix, so their SVG ids do not clash`
- The check groups tick the selected options and disable the rest at the maximum; the industry picker shows the picked
  industries as chips and the rest in a list.
  `src/lib/components/site-views.test.ts::CheckGroup::ticks the selected options and keeps the parameter with an empty hidden input`
  `src/lib/components/site-views.test.ts::CheckGroup::disables the unticked options once the maximum is reached`
  `src/lib/components/site-views.test.ts::IndustryPicker::shows picked industries as chips and the rest in the list`
  `src/lib/components/site-views.test.ts::IndustryPicker::disables the list when full and says when nothing is left`
- An anonymous request reads only the public keys of the query: the default view whatever the query says, and the
  display `v` as the one exception; an interactive request reads the whole query.
  `src/lib/server/access.test.ts::pageParams::hands anonymous requests only the keys a page names as public`
  `src/lib/server/access.test.ts::pageParams::hands the real query to interactive requests`
  `src/routes/page.server.test.ts::home loader::gives anonymous visitors the default view whatever the query says`
  `src/routes/page.server.test.ts::home loader::lets anonymous visitors switch to the table, and only that`
  `src/routes/page.server.test.ts::home loader::reads the display for interactive requests too`
  `src/routes/page.server.test.ts::home loader::reads the query for interactive requests`
- A complete anonymous result is cached publicly for a day; a partial result, or one without the NYU industry list, is
  never cached.
  `src/routes/page.server.test.ts::home loader::caches a complete anonymous result publicly`
  `src/routes/page.server.test.ts::home loader::never caches a partial result`
  `src/routes/page.server.test.ts::home loader::shows an error and caches nothing when the NYU list cannot be loaded`
- An interactive request is private and uncached, set by hooks over the loader's header.
  `src/hooks.server.test.ts::handle::treats a session plus the matching bypass cookie as interactive and private`
  `src/hooks.server.test.ts::handle::keeps a session without the bypass cookie anonymous and leaves the loader header`
- Every multiple resolves in every region of the real NYU files, and the default industries exist; run monthly, not on
  each change.
  `src/lib/server/nyu.live.ts::live NYU data::every multiple resolves in every region`
  `src/lib/server/nyu.live.ts::live NYU data::default industries exist in the US pe column`
- The page shows the login prompt to an anonymous visitor, the "Pick at least one..." notice for an empty selection,
  and a footnote listing each unavailable-data message once.
  `src/routes/page.server.test.ts::home page::shows the login prompt to an anonymous visitor, and the form instead when interactive`
  `src/routes/page.server.test.ts::home page::asks to pick at least one of each when the selection is empty`
  `src/routes/page.server.test.ts::home page::lists each unavailable-data message once in a footnote`
