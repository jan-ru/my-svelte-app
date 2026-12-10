# One company's financials, prices, profile, news and peers (`/financials`)

- **Date:** 2026-12-09
- **Status:** written after the fact; describes the code as it is at release 2026.12.09
- **Issues:** #25 (the page), #32 (Yahoo), #64 (Ratios, Estimates, Earnings, Peers), #99 (Eulerpool), #101 (Supply
  chain), #122 (shared Company menu), #126 (segmented controls), #131 (condensed balance sheet), #134 (heading), #135
  (tabs a source cannot show), #230 (providers and standard models)
- **Decision record:** ADR-004 (private, never cached publicly), ADR-005 (a view never mixes data sources); ADR-014
  and ADR-015 for the login and page access. An older spec, `2026-10-25-financials-page-design.md`, covers the first
  version of the page.

## Goal

Show one listed company, looked up by ticker, from one data source at a time: the annual (or trailing) income
statement, balance sheet and cash flow statement, and tabs for ratios, estimates, earnings, peers, supply chain, news,
the share price and the company profile. The page is for signed-in people only and is never cached publicly.

This spec covers the page, its URL, the choice of source, the tab loaders and the views. The fetchers behind them (FMP,
Yahoo, Eulerpool, their caches, Effect and error text) are in the data-sources spec,
`2026-12-09-data-sources-design.md`. The valuation page is in `2026-12-08-valuation-multiples-design.md`, the Client
page in `2026-12-06-client-files-design.md` and `2026-12-09-client-navigation-design.md`, and who may open a page in
`2026-12-08-page-access-design.md`. Sign in with Google is in `2026-11-26-google-sign-in-design.md`.

## Decisions

| Question | Decision |
|---|---|
| Who may use it | A signed-in person whose `PAGE_ACCESS` grants `/financials` (ADR-014, ADR-015). Anyone else sees a short description and a login prompt, or, when signed in without the page, "Your account does not have access to this page. Ask an administrator." |
| Caching | Always `Cache-Control: private, no-store`, with or without a session (ADR-004). |
| State | In the URL: `symbol`, `tab`, `statement`, `period`, `detail`, `source` (ADR-002). A view can be bookmarked or shared. The server stores nothing. |
| What is fetched | Only the selected tab, and for the Financials tab only the selected statement. |
| Source | One per view, decided by `resolveSource` in `src/lib/source.ts` (ADR-005). Figures from two sources are never merged, and a missing figure is not filled from another source. |
| Default source | FMP for a ticker without a dot, Yahoo for one with a dot. Eulerpool only when asked for (`source=eulerpool`). |
| Periods | Annual (the last 5 fiscal years) and TTM. TTM is Yahoo only; FMP's plan has none (`FMP_SUPPORTS_TTM = false`) and Eulerpool's trailing figures mix units. |
| Missing model | A tab the source cannot serve is greyed out in the menu with the reason, and says who serves it when opened anyway. |
| Keys | `FMP_API_KEY` and `EULERPOOL_API_KEY` are read in `+page.server.ts` and passed to the loaders. A source with a key and no key set shows "The ... key is not configured". Yahoo needs none. |
| Errors | A failed fetch becomes a fixed message for the visitor and a logged event without the ticker, key, URL or upstream text. |

## The URL (`src/lib/financials-nav.ts`)

- `parseNav` reads `tab` (default `financials`), `statement` (`income`, `balance`, `cashflow`; default `income`),
  `period` (`annual`, `ttm`; default `annual`), `detail` (`condensed`, `full`; unset unless given) and `source` (set
  only for a known source). An unknown value falls back to the default. `navHref` writes them back in that order after
  `symbol`, leaving out an empty symbol, an unset `detail` and an unset `source`.
- `parseSymbol` (`src/lib/symbol.ts`) upper-cases and trims, accepts letters, digits, dots, dashes and a leading caret
  up to 15 characters, and rejects anything that could change a URL.
- The ticker form carries every other parameter, `source` included, so a new ticker keeps the view's settings; a source
  that does not serve the new ticker falls back through `resolveSource` (a decision in #33).
- An old `?from=` link is answered with a redirect to `/login`, which returns to the page (`loginHref`).
- A logged-in browser that lost the bypass cookie gets it back from the loader (`bypassToRestore`), so the public pages
  are interactive again.

## The tabs

`TABS` lists them in menu order: Financials, Ratios, Estimates, Earnings, Peers, Supply chain (test), News, Stock
Price, Company Data. The vertical Company menu (`company-menu.ts`, `SideMenu`) shows them for the same ticker, then a
last entry, Valuation, which opens `/financials/valuation` with the ticker and the source asked for. The Client menu
above it is described in the client-navigation spec.

`TAB_LOADERS` in `src/lib/server/financials.ts` is typed over every tab, so a tab added to `TABS` does not compile
until it has a loader. A loader returns one `FinancialsView` state (`ready`, `peers`, `supply`, `profile`, `news`,
`price`; and `locked`, `unconfigured`, `idle`, `invalid` before any fetch).

`TAB_NEEDS` names the model a tab needs beyond the ones every source serves (statement, profile, prices): `ratios`,
`estimates`, `earnings`, `peers`, `supplyChain` and `news`. `tabAvailable(source, tab)` follows what `PROVIDERS` says
the source serves:

| Source | Tabs it can show |
|---|---|
| FMP | Financials, Ratios, Estimates, Earnings, Peers, News, Stock Price, Company Data |
| Yahoo | Financials, News, Stock Price, Company Data |
| Eulerpool | Financials, Supply chain, Stock Price, Company Data |

The menu greys out the others with "Not provided by <source>"; an open tab the source cannot show stays marked as
current. A loader whose fetcher is absent answers with `notOfferedMessage`, for example "Company news is only
available from Financial Modeling Prep or Yahoo Finance, not Eulerpool. Choose FMP or Yahoo Finance." The words "for a
US ticker" are added only when every other provider is US only.

## Choosing the source (`src/lib/source.ts`)

- `PROVIDERS` declares each source's label, full name, website, key variable, whether it serves US listings only, and
  the standard models it serves. The source switch, the menu, the messages and `offeredSources` are derived from it. It
  is browser-safe because the menu and the switch also run in the browser. The server side of the same declaration is
  in the data-sources spec.
- `isUsListing`: a ticker without a dot is a US listing. A share class uses a dash (`BRK-B`), so a dot is an exchange
  suffix (`ABN.AS`).
- `resolveSource(requested, symbol)`: `eulerpool` when asked for, whatever the ticker; otherwise Yahoo for a ticker
  with a dot, whatever was asked for; otherwise the request or FMP.
- `offeredSources(symbol)` is all three for a US ticker and Yahoo and Eulerpool for any other. With one offered source
  the page shows "Source: <label>" instead of a switch.
- `contextOf` (in `financials.ts`) checks in this order: no session gives `locked`; a blank ticker gives `idle`; a bad
  ticker gives `invalid`; a source that needs a key it does not have gives `unconfigured`. Only then does it pick the
  fetchers (`fetchersOf`) and call the tab's loader. The key check follows the ticker's source, so a European ticker
  works without an FMP key.
- Notes on the page: Yahoo's data is "unofficial and may be delayed"; Eulerpool's carries "Data by Eulerpool", says
  annual statements only and that prices are approximated from daily quotes.

## Periods and the source switch (`src/lib/segments.ts`)

Segmented controls are lists of `Segment` values (`label`, `href`, `current`, optional `title`); `SegmentedNav` renders
them, and an option with a null `href` is shown disabled with its reason.

- `periodSegments`: Latest 5 years and TTM. A period the source cannot serve is disabled with "Trailing twelve months
  is not available from <source>. Choose Yahoo." `effectivePeriod` turns an unavailable period into annual, so the
  loader never asks FMP or Eulerpool for TTM, and the statement title says which period was shown.
- `sourceSegments`: one link per offered source, each keeping the page state.
- `detailSegments`: Condensed and Full, shown only for the balance sheet; unset means condensed.

## Statements

`loadStatement` fetches only the selected statement for the effective period, builds a table with `buildTable`
(`src/lib/statements.ts`) and shows it in `FinancialTable`.

- One column per fiscal year (oldest to newest as the source gives them), or one "TTM" column; one row per line.
  Money is shown in millions with one decimal, per-share figures with two decimals unscaled, a tax rate as a percentage,
  a missing value as "n/a". Ratios and estimates have their own formats (`formatRatio`, `formatEstimate`).
- The title is "Income statement", "Balance sheet" or "Cash flow statement", with "(trailing twelve months)" for TTM.
  The TTM balance sheet is the latest annual one, so it is titled "Latest balance sheet".
- A statement with no years says "<source> has no annual statements for <ticker>" (or no trailing-twelve-month figures)
  and points to the other tabs. A failed fetch shows that source's failure message for the selected statement only.
- The currency of the filing is noted above the table. The ratio, estimate and earnings tables carry none, since their
  figures are not amounts in it.
- Ratios, Estimates and Earnings are FMP's: Ratios shows plain-number ratios, Estimates the analyst estimates with the
  price target, Earnings the earnings history. The price target is an extra: a failure there is logged and never hides
  the estimates table.
- Peers is FMP's list of peer tickers, each linked to its own financials.

## The condensed balance sheet (`src/lib/condensed.ts`)

`condenseBalance` is a pure function over a `Statement`, so it is the same for every source. It runs only for the
balance sheet and only when `detail` is not `full`.

- Each condensed line (`CONDENSED_BALANCE`, in display order) lists the names the sources give it. The first name that
  has a figure in any year is used for the whole row, and a year without one shows as missing. FMP and Yahoo names both
  work.
- The four Other lines (current and non-current assets, current and non-current liabilities) are worked out per year as
  what is left of the subtotal, so the rows add up to their subtotals. When a subtotal is missing for a year, the
  source's own "other" figure is used and the rows may not add up.
- Equity is one total, and the sheet is not forced to balance: liabilities plus equity can differ from assets by
  minority interest, depending on the source.
- A statement with no known line is returned unchanged, so the table is never empty because of the mapping.
- Keys are unique. A new source name goes into `from`; a new line goes into `CONDENSED_BALANCE` with a test.

## Supply chain (test)

Marked "test" in the tab and on the page: an experiment that may change or go away. Eulerpool only; another source gets
"The supply chain is only available from Eulerpool, not <source>. Choose Eulerpool." without a call being made.

- The loader asks `fetchers.supplyChain`, and shows the result only when it holds at least one link; otherwise "Eulerpool
  lists no suppliers or customers for <ticker>."
- `SupplyChainView` lists each company by name with what it is to the ticker (supplier, customer or both,
  `relationship`), its country and industry, and the 1-year and 3-month share-price correlations (`formatCorrelation`:
  sign and two decimals). A company with a usable ticker links to its own financials; the others are plain text, and
  names are escaped.
- The list is not ranked and says so. It warns that the list is leads to check: it holds real suppliers and customers
  next to unrelated companies, misses real ones, gives no size for a relationship, and its correlations do not separate
  the real ones. `describeSupplyChain` counts the links and says how many are shown when some are left out.

## Prices, profile and news

- **Stock Price** (`prices.ts`, `PriceView`, `LineChart`): the last close, the day change (amount and percent, none for
  a single point or a zero previous close), the 52-week range of closes and the volume, a line chart of the last year of
  daily closes and a table, newest first. It is end-of-day data from one call to the active source for a window of
  exactly one year back from today, in UTC (`oneYearWindow`, 29 February maps to 28 February). Cached for 1 hour per
  ticker. Eulerpool's prices are approximated from daily quotes and have no volume.
- **Company Data** (`ProfileView`): the profile from the active source, cached for 24 hours. The website link opens in a
  new tab and only an http(s) URL is linked (`safeUrl`). Without a profile the page says "No company profile found for
  <ticker>."
- **News** (`NewsList`): the latest 20 articles, cached for 15 minutes. A headline without a link is plain text, links
  open in a new tab and API text is escaped. The list warns when the source is Yahoo, which matches by company name and
  is looser than FMP's.
- **Heading** (`company-heading.ts`, loaded by `loadIdentity` beside the tab): "International Business Machines
  Corporation (NYSE:IBM)". Name and short exchange come from the profile of the same source the view uses (FMP's
  `exchange`, Yahoo's `exchangeName`, none from Eulerpool, which gives "SAP SE (SAP.DE)"). When the profile is missing
  or fails the heading is the ticker alone and nothing is shown or logged. The tab title stays short.

## Access, caching and environment

- The loader sets `Cache-Control: private, no-store` on every request, and `hooks.server.ts` does the same for the
  whole route, with or without a session (ADR-004).
- `$app/env/private` is read in `hooks.server.ts`, `src/routes/financials/` and `src/routes/login/` only. The page
  reads `FMP_API_KEY`, `EULERPOOL_API_KEY`, `ISR_BYPASS_TOKEN` and the Google sign-in settings there and hands the two
  keys to `loadFinancials` and `loadIdentity` under their own names.
- Without a session (`locals.authed` false) the page shows what it is and a login prompt that returns to the same URL,
  and no fetcher is called. When the deployment's sign-in is not configured it says so. With a session but no grant it
  shows the access message instead (`locals.denied`).
- The FMP URL and key and Yahoo's error text are never returned to a visitor or logged. A failure is logged as
  `source_failed` with the source, the part, the outcome and a fixed detail.
- The terms of the three sources limit who may be added to `ALLOWED_EMAILS` (see `docs/financials.md`): FMP's may
  restrict sharing, Yahoo's target personal use, and Eulerpool's free tier is personal and non-commercial and asks for
  its credit.

## Testing

- `src/lib/server/financials.test.ts`, `financials-eulerpool.test.ts` and the cache tests run the loaders with injected
  fetchers, so no test calls the network. `financials-views.test.ts` renders each view component with `svelte/server`;
  there is no DOM library.
- `source.test.ts`, `financials-nav.test.ts`, `segments.test.ts`, `company-menu.test.ts`, `condensed.test.ts`,
  `statements.test.ts`, `prices.test.ts`, `supply-chain.test.ts`, `symbol.test.ts` and `company-heading.test.ts` cover
  the pure parts.
- `src/routes/financials/page.server.test.ts` covers the loader's headers, keys and redirects, and the
  page's access and source notices rendered from it; `src/hooks.server.test.ts` covers the route's caching.
- Adding a tab: an entry in `TABS`, a loader in `TAB_LOADERS`, and for a model not every source serves, the steps in
  `docs/financials.md`. The `every tab` test fails when a loader answers with another tab's view.

## Out of scope

- The fetchers, caches and the Effect and source boundaries: the data-sources spec.
- Valuation, case mode and Eulerpool's fair value and quality score: the valuation spec. They sit under `/financials`
  but are separate pages with their own permission.
- The Client page and the Client menu: the client specs.
- Sign in with Google, the session and page access: the sign-in and page-access specs.
- Live prices, intraday data, currency conversion and TTM for FMP or Eulerpool.

## Behaviour

Each statement cites the Vitest tests that prove it (jan-ru/control-tower ADR-0016), as `file::describe::test`.

- The page state is in the URL: `tab`, `statement` and `period` default to financials, income and annual, an unknown
  value falls back to the default, and the href reads back to the same state.
  `src/lib/financials-nav.test.ts::parseNav::defaults to financials / income / annual`
  `src/lib/financials-nav.test.ts::parseNav::accepts every valid value`
  `src/lib/financials-nav.test.ts::parseNav::falls back to the default for unknown values`
  `src/lib/financials-nav.test.ts::navHref::keeps the symbol and all three choices`
  `src/lib/financials-nav.test.ts::navHref::omits an empty symbol`
  `src/lib/financials-nav.test.ts::navHref::round-trips through parseNav`
- `detail` and `source` are in the state only when asked for, and `source` only when it is a known source.
  `src/lib/financials-nav.test.ts::detail::is only set when asked for, and survives the round trip`
  `src/lib/financials-nav.test.ts::source parameter::is absent from the nav unless a valid source is given`
  `src/lib/financials-nav.test.ts::source parameter::is written to the href only when present, after the period`
- A ticker is upper-cased and trimmed, and one that is empty, too long or holds characters that could alter a URL is
  invalid.
  `src/lib/symbol.test.ts::parseSymbol::upper-cases and trims`
  `src/lib/symbol.test.ts::parseSymbol::accepts dots, dashes and a leading caret`
  `src/lib/symbol.test.ts::parseSymbol::rejects empty, missing and over-long input`
  `src/lib/symbol.test.ts::parseSymbol::rejects characters that could alter a URL`
- The ticker and page state survive the login page, and an old `?from=` link is sent on to `/login`.
  `src/lib/financials-nav.test.ts::login round trip::keeps the ticker and page state through the login page`
  `src/routes/financials/page.server.test.ts::load::sends an old login link on to the login page`
- The page is `private, no-store` in its loader and in the hooks, with or without a session.
  `src/routes/financials/page.server.test.ts::load::is private and uncached`
  `src/hooks.server.test.ts::handle::is private and uncached on /financials, with or without a session`
- A logged-in browser that lost the bypass cookie gets it back, and no cookie is set for an anonymous or an already
  interactive request.
  `src/routes/financials/page.server.test.ts::load::gives a logged-in browser that lost the bypass cookie its cookie back`
  `src/routes/financials/page.server.test.ts::load::sets no cookie when anonymous or already interactive`
- Both API keys reach the loader and the heading's loader, each under its own name.
  `src/routes/financials/page.server.test.ts::load::hands both API keys to the loader, each under its own name`
- Without a session nothing is fetched and the view is `locked`; a blank or bad ticker is `idle` or `invalid` before
  any key is needed; a missing key for the ticker's source is `unconfigured` and the source is not called.
  `src/lib/server/financials.test.ts::loadFinancials::does not call FMP without a session`
  `src/lib/server/financials.test.ts::loadFinancials::says idle or invalid for a blank or bad ticker even without an API key`
  `src/lib/server/financials.test.ts::loadFinancials::does not call FMP without an API key`
  `src/lib/server/financials.test.ts::loadFinancials::is idle without a ticker and invalid for a bad one, without calling FMP`
- The source of a view is decided per ticker: FMP for a US ticker unless Yahoo is asked for, Yahoo for any ticker with a
  dot whatever was asked for, and Eulerpool for any ticker but only when asked for.
  `src/lib/source.test.ts::isUsListing::treats tickers without a dot as US, including dashed share classes`
  `src/lib/source.test.ts::isUsListing::treats a dot suffix as an exchange suffix`
  `src/lib/source.test.ts::resolveSource::uses FMP for US tickers unless Yahoo is requested`
  `src/lib/source.test.ts::resolveSource::forces Yahoo for non-US tickers, whatever was requested`
  `src/lib/source.test.ts::resolveSource with Eulerpool::serves any ticker, US or not, but only when it is asked for`
  `src/lib/server/financials.test.ts::sources::serves a non-US ticker from Yahoo only, without an FMP key`
  `src/lib/server/financials.test.ts::sources::ignores source=fmp for a non-US ticker`
  `src/lib/server/financials.test.ts::sources::serves a US ticker from FMP by default and from Yahoo on request`
  `src/lib/server/financials-eulerpool.test.ts::Eulerpool as the source::is never chosen unless asked for`
- A view uses one source's fetchers and one key: FMP's key only for FMP views, Eulerpool's own key for Eulerpool and no
  FMP key sent to it, and a failure message names the source that served the view.
  `src/lib/server/financials.test.ts::sources::needs the FMP key only for FMP views`
  `src/lib/server/financials-eulerpool.test.ts::Eulerpool as the source::serves any ticker when asked, US or not, with its own key`
  `src/lib/server/financials-eulerpool.test.ts::Eulerpool as the source::needs its own key, not FMP`
  `src/lib/server/financials-eulerpool.test.ts::Eulerpool as the source::does not need an FMP key or send one`
  `src/lib/server/financials-eulerpool.test.ts::fetchersOf and keyOf::pick the set and the key of a source, with single members replaceable`
  `src/lib/server/financials.test.ts::sources::names the effective source in failure messages`
- FMP serves US tickers only, so a foreign ticker is offered Yahoo and Eulerpool and a US ticker all three.
  `src/lib/source.test.ts::offeredSources::offers FMP for a US ticker and not for a foreign one`
  `src/lib/source.test.ts::the provider catalogue (#230)::keeps the full name, the website and the US-only flag per provider`
- TTM is Yahoo only: the period toggle disables it for FMP and Eulerpool with the reason, the loader asks them for
  annual statements and the title says so, and Yahoo is asked for TTM.
  `src/lib/source.test.ts::periods::keeps TTM unavailable for FMP while the plan lacks it, and available for Yahoo`
  `src/lib/source.test.ts::periods::offers Eulerpool annual statements only`
  `src/lib/source.test.ts::periods::turns an unavailable period into annual`
  `src/lib/segments.test.ts::periodSegments::disables TTM under FMP, with the reason, and keeps annual a link`
  `src/lib/segments.test.ts::periodSegments::offers TTM as a link under Yahoo and marks the chosen period`
  `src/lib/server/financials.test.ts::sources::never asks FMP for TTM: the period becomes annual`
  `src/lib/server/financials.test.ts::sources::asks Yahoo for TTM when it is the source`
  `src/lib/server/financials-eulerpool.test.ts::Eulerpool as the source::asks for annual statements even when TTM was requested, and says so in the title`
- The source switch links each offered source and keeps the page state.
  `src/lib/segments.test.ts::sourceSegments::links each offered source, keeping the page state, and marks the active one`
- Every tab has a loader that answers with its own view, and a loader fetches only what its tab needs.
  `src/lib/server/financials.test.ts::every tab::has a loader that answers with its own view, and none falls through to another`
  `src/lib/server/financials.test.ts::loadFinancials::fetches only the selected statement, with the period`
  `src/lib/server/financials.test.ts::company and news tabs::loads only the profile on the company tab`
  `src/lib/server/financials.test.ts::company and news tabs::loads only the news on the news tab`
- A tab is available for a source only when the source serves the model it needs, the menu greys out the others with
  the reason, and a view opened anyway says which sources serve it.
  `src/lib/financials-nav.test.ts::tabAvailable::follows what each source serves`
  `src/lib/company-menu.test.ts::companyMenu::lists every Financials tab, then Valuation`
  `src/lib/company-menu.test.ts::companyMenu::disables the tabs the source cannot show, with the reason`
  `src/lib/company-menu.test.ts::companyMenu::keeps an open tab the source cannot show marked as current`
  `src/lib/source.test.ts::the provider catalogue (#230)::says who serves a model the source lacks, and adds "for a US ticker" only when all of them are US only`
  `src/lib/source.test.ts::the provider catalogue (#230)::says plainly when no other source serves it`
  `src/lib/server/financials-eulerpool.test.ts::Eulerpool as the source::says there is no news instead of failing`
  `src/lib/server/financials-eulerpool.test.ts::supply chain tab::says it is Eulerpool only when another source is in use, without calling anyone`
- The Company menu carries the ticker and the statement, period and source to every link, and ends with Valuation for
  the same ticker and source.
  `src/lib/company-menu.test.ts::companyMenu::carries the ticker to every link`
  `src/lib/company-menu.test.ts::companyMenu::keeps the statement, period and source of the Financials page`
  `src/lib/company-menu.test.ts::companyMenu::marks Valuation as current on the valuation page`
  `src/lib/company-menu.test.ts::companyMenu::carries the source asked for on the Valuation page to every link`
  `src/lib/company-menu.test.ts::companyMenu::opens the tabs at their defaults and Valuation bare without a ticker`
- A statement is titled for its kind and period, and a TTM balance sheet is the latest one. The table has one column per
  year and one row per line, formats money, per-share figures, tax rates and missing values by their kind, and labels a
  trailing column TTM.
  `src/lib/server/financials.test.ts::statementTitle::names each statement, and the TTM balance sheet as the latest one`
  `src/lib/statements.test.ts::buildTable::has one column per year and one row per line`
  `src/lib/statements.test.ts::buildTable::is empty without years`
  `src/lib/statements.test.ts::buildTable period::labels the column TTM for trailing twelve months`
  `src/lib/statements.test.ts::formatValue::shows money in millions with one decimal`
  `src/lib/statements.test.ts::formatValue::shows per-share figures with two decimals, unscaled`
  `src/lib/statements.test.ts::formatValue::shows n/a for missing values`
  `src/lib/statements.test.ts::formatValue for a tax rate::writes the fraction as a percentage, not as millions`
- A statement with no figures, or a fetch that fails, shows a message for the selected statement only and points to the
  other tabs; the failure is logged without the key or a URL, and an error that is not a `SourceError` is shown as
  unavailable.
  `src/lib/server/financials.test.ts::loadFinancials::reports a failure for the selected statement only`
  `src/lib/server/financials.test.ts::loadFinancials::points to the other tabs when a source has no statements`
  `src/lib/server/financials.test.ts::loadFinancials::says so when there are no figures`
  `src/lib/server/financials.test.ts::loadFinancials::logs failures without the key and without a URL`
  `src/lib/server/financials.test.ts::loadFinancials::treats a non-SourceError as unavailable and logs nothing sensitive`
  `src/lib/components/financials-views.test.ts::FinancialTable::shows the message instead of a table`
- The balance sheet is condensed unless `detail=full` is asked for, the other statements never are, and the detail
  toggle treats an unset value as condensed.
  `src/lib/server/financials.test.ts::balance sheet detail::is condensed unless asked for in full`
  `src/lib/server/financials.test.ts::balance sheet detail::never condenses the other statements`
  `src/lib/segments.test.ts::detailSegments::treats an unset detail as condensed and links to the other`
  `src/lib/segments.test.ts::detailSegments::marks full as current`
- The condensed lines come in a fixed order from either source's names, the first name with a figure is used for the
  whole row, and a statement with no known line is shown in full.
  `src/lib/condensed.test.ts::condenseBalance::keeps the condensed lines in a fixed order and drops the rest (FMP names)`
  `src/lib/condensed.test.ts::condenseBalance::understands Yahoo names`
  `src/lib/condensed.test.ts::condenseBalance::uses a later name when the first has no figure, and shows a missing year as null`
  `src/lib/condensed.test.ts::condenseBalance::returns the statement unchanged when no line is known`
  `src/lib/condensed.test.ts::condenseBalance::has unique keys`
- The four Other lines are what is left of each subtotal, so the rows add up, and fall back to the source's own figure
  when a subtotal is missing.
  `src/lib/condensed.test.ts::condenseBalance::works out the other lines as what is left of each subtotal, so the rows add up`
  `src/lib/condensed.test.ts::condenseBalance::falls back to the source's own other figure when a subtotal is missing`
- The Supply chain tab shows Eulerpool's links with its key, says so when there are none, reports a failure without the
  key, and needs the Eulerpool key like every Eulerpool view.
  `src/lib/server/financials-eulerpool.test.ts::supply chain tab::shows the supply chain from Eulerpool with its key`
  `src/lib/server/financials-eulerpool.test.ts::supply chain tab::says so when Eulerpool lists no links`
  `src/lib/server/financials-eulerpool.test.ts::supply chain tab::reports a failure without the key and keeps the log free of it`
  `src/lib/server/financials-eulerpool.test.ts::supply chain tab::needs the Eulerpool key like every Eulerpool view`
- The Supply chain view lists each company with what it is, where, its industry and both correlations, links only a
  usable ticker, escapes names, is labelled a test, and warns that the list is leads and not ranked by size.
  `src/lib/components/financials-views.test.ts::SupplyChainView::lists each company with what it is, where, its industry and both correlations`
  `src/lib/components/financials-views.test.ts::SupplyChainView::names the table for screen readers and sets the ticker beside the company`
  `src/lib/components/financials-views.test.ts::SupplyChainView::links a company whose ticker is usable and leaves the others as text, escaping names`
  `src/lib/components/financials-views.test.ts::SupplyChainView::warns that the list is leads to check, not a verified supply chain, and not ranked by size`
  `src/lib/components/financials-views.test.ts::SupplyChainView::says it is a test, with or without data`
  `src/lib/components/financials-views.test.ts::SupplyChainView::shows only the message when there is no supply chain`
  `src/lib/supply-chain.test.ts::relationship::names what the company is to the one asked for`
  `src/lib/supply-chain.test.ts::formatCorrelation::shows the sign and two decimals`
  `src/lib/supply-chain.test.ts::describeSupplyChain::counts the links, and says how many are shown when some are left out`
- Stock Price summarises the last close, the day change and the range of closes, draws the last year, and covers the
  edge cases of no points, one point and a zero previous close; the one-year window is exact in UTC, leap day included.
  `src/lib/prices.test.ts::summarise::returns null for no points`
  `src/lib/prices.test.ts::summarise::computes last close, day change and the range of closes`
  `src/lib/prices.test.ts::summarise::has no change for a single point`
  `src/lib/prices.test.ts::summarise::has no percent when the previous close is zero`
  `src/lib/prices.test.ts::oneYearWindow::spans exactly one year back, in UTC`
  `src/lib/prices.test.ts::oneYearWindow::maps 29 February to 28 February of the previous year`
  `src/lib/components/financials-views.test.ts::PriceView::shows the last close, the day change, the chart and the data table (newest first)`
  `src/lib/components/financials-views.test.ts::PriceView::shows the message and no chart without prices`
- Profile and news are cached for 24 hours and 15 minutes and prices for 1 hour, per ticker, and prices are asked for a
  one-year window ending today.
  `src/lib/server/financials-info-cache.test.ts::info caches::uses 24 h for the profile and 15 min for news`
  `src/lib/server/financials-info-cache.test.ts::info caches::serves repeat calls from cache and refreshes news after its lifetime but not the profile`
  `src/lib/server/financials-info-cache.test.ts::info caches::caches prices for 1 h per symbol`
  `src/lib/server/financials-yahoo-cache.test.ts::Yahoo caches::keeps prices for 1 h, news for 15 min and the profile for 24 h, per symbol`
  `src/lib/server/financials-cache.test.ts::cachedFetcher::keeps annual and TTM results in separate cache entries`
- The profile view links the website only as an external link, news links are external and API text is escaped, and
  Yahoo's news carries a warning that it is matched by company name.
  `src/lib/components/financials-views.test.ts::ProfileView::shows the facts, an external website link and the description`
  `src/lib/components/financials-views.test.ts::ProfileView::shows the message and no About section without a profile`
  `src/lib/components/financials-views.test.ts::NewsList::lists headlines as external links with publisher and snippet`
  `src/lib/components/financials-views.test.ts::NewsList::shows a headline without a link as plain text`
  `src/lib/components/financials-views.test.ts::NewsList::warns that Yahoo matches by company name, and FMP does not`
  `src/lib/components/financials-views.test.ts::NewsList::escapes text that came from an API`
- The heading names the company with its exchange and ticker, drops the exchange when the source has none, and falls
  back to the ticker alone when there is no profile or name; the name comes from the source the view uses.
  `src/lib/company-heading.test.ts::companyHeading::gives the name with the exchange and ticker`
  `src/lib/company-heading.test.ts::companyHeading::leaves the exchange out when the source has none`
  `src/lib/company-heading.test.ts::companyHeading::falls back to the ticker without a profile or a name`
  `src/lib/server/financials.test.ts::loadIdentity::reads the name and short exchange from the source the view uses`
  `src/lib/server/financials.test.ts::loadIdentity::is null when there is nothing to look up or the profile fails`
- A person signed in without a grant for `/financials` sees "Your account does not have access to this page", and the
  page carries the Yahoo and Eulerpool notices ("Data by Eulerpool").
  `src/routes/financials/page.server.test.ts::financials page::tells a person signed in without a grant that the account has no access, and offers no login`
  `src/routes/financials/page.server.test.ts::financials page::carries the Yahoo notice on Yahoo data and "Data by Eulerpool" on Eulerpool data`
- Ratios, Estimates and Earnings are FMP tables: ratios as plain numbers, estimates with the price target, earnings with
  per-share and amount formatting. A failing price target never hides the estimates table, and a ratios failure is
  mapped to a message and logged without the key. Peers lists the peers and says so when there are none or the call
  fails. Yahoo has none of the four, and no FMP fetcher is called for it.
  `src/lib/server/financials.test.ts::loadFinancials::ratios tab::builds a table of plain-number ratios from the ratios fetcher only`
  `src/lib/server/financials.test.ts::loadFinancials::ratios tab::says so when FMP has no ratios for the company`
  `src/lib/server/financials.test.ts::loadFinancials::ratios tab::maps a plan error to a message and logs without the key`
  `src/lib/server/financials.test.ts::loadFinancials::ratios tab::does not offer ratios from Yahoo and does not call FMP`
  `src/lib/server/financials.test.ts::loadFinancials::ratios tab::guards: no session, no key, no ticker, bad ticker`
  `src/lib/server/financials.test.ts::loadFinancials::estimates, earnings and peers tabs::shows estimates with the price target`
  `src/lib/server/financials.test.ts::loadFinancials::estimates, earnings and peers tabs::keeps the estimates table when only the price target fails`
  `src/lib/server/financials.test.ts::loadFinancials::estimates, earnings and peers tabs::does not hide a failing price target behind an estimates failure`
  `src/lib/server/financials.test.ts::loadFinancials::estimates, earnings and peers tabs::shows earnings with per-share and amount formatting`
  `src/lib/server/financials.test.ts::loadFinancials::estimates, earnings and peers tabs::lists peers, and says so when there are none or the call fails`
  `src/lib/server/financials.test.ts::loadFinancials::estimates, earnings and peers tabs::has no earnings, estimates or peers from Yahoo and calls none of the FMP fetchers`
