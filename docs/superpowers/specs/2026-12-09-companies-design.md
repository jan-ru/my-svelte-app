# The company list (`/companies`)

- **Date:** 2026-12-09
- **Status:** written after the fact; describes the code as it is at release 2026.12.09
- **Issues:** #19 (company lists), #38 (primary sector and sub group), #39 (counts in the status line), #40 (region and
  sector filters, reset button, multiples link), #43 (public page, interactive after login), #120 (link logic moved out
  of the component)
- **Decision record:** ADR-003 (public pages are cached, login unlocks them), ADR-006 (generated JSON, typed by hand)

## Goal

List the companies of the NYU Stern (Damodaran) company list with the industry and SIC code NYU files each one under,
let a signed-in person filter and page through them, and link each row to its quote page and, where it can, to
Financials. Anonymous visitors get a cached preview of the first rows.

## Decisions

| Question | Decision |
|---|---|
| Where the data comes from | NYU's `indname.xls`, sheet "By industry", turned into `src/lib/data/companies.json` by `pnpm run build:companies`. The file is committed and never edited by hand. |
| Which industry a company has | The one NYU assigns. Nothing is derived here. |
| Where it is read | On the server only: `+page.server.ts` imports the JSON; the page gets one filtered page of rows. |
| What anonymous visitors see | The first 20 companies of the unfiltered list, cached for a day. They cannot filter, search or page. |
| Which query parameters a visitor may use | None when anonymous (`pageParams(locals.interactive, url)` with no public keys); all of them when interactive. |
| Filtering | In memory over the whole list on each request; the filters are in the URL (ADR-002). |
| Quote links | Built from the ticker by pure functions; the page makes no network call. |
| Financials button | FMP for US exchange listings, Yahoo for other rows that map to a Yahoo symbol, none otherwise. Shown only when interactive. |

## The data (`scripts/build-companies.ts`, `docs/crosswalk.md`)

- Usage: `node scripts/build-companies.ts <path-to-indname.xls>` (`pnpm run build:companies`). It reads the sheet
  "By industry" with `xlsx`, skips the header row and exits with a message when the sheet is missing.
- A row with no name or no industry is dropped. Text is trimmed and runs of white space become one space.
- Columns used: 0 name, 1 ticker, 2 industry, 3 primary sector, 4 SIC code, 5 country, 6 region (NYU's group), 7 sub
  group. The SIC code is kept as four digits (padded with zeros) when it is one to four digits, and is empty otherwise.
- Repeated text (industry, country, region, sector, sub group) is stored once in a lookup list, and each company row
  holds the list indexes. A row is
  `[name, ticker, sic, industry, country, region, sector, subGroup]`.
- Companies are sorted by name (`localeCompare`). The file also holds `generated`, the build date as `YYYY-MM-DD`,
  which the page shows.
- `src/lib/data/companies.d.json.ts` gives the import its type (`CompanyData`, in `src/lib/companies.ts`), so importers
  do not cast. `src/lib/data.test.ts` checks that the real file has that shape.
- Rebuild it together with the crosswalk when NYU publishes a new `indname.xls`. The NYU pages state no licence terms;
  `docs/crosswalk.md` says to check them before the file leaves this repository.

## Filtering and paging (`queryCompanies` in `src/lib/companies.ts`)

- The filters are `industry`, `sic`, `country`, `region`, `sector`, `q` and `page`. An unknown industry, country, region
  or sector matches nothing.
- `industry`, `region` and `sector` match the exact name; `sic` matches the exact four-digit code.
- `q` is split on white space. Every word must occur, in any case, in the name or in the ticker.
- `country` is applied last. The country list offered to the form is the countries among the matches of the other
  filters, with their counts, largest first (ties by name), so choosing a country never empties its own menu.
- 50 rows per page (`PAGE_SIZE`). The page number is clamped to the range and a non-number becomes page 1.
- `distinct` counts the industries, sectors, regions, sub groups and exchanges among all matches, country filter
  included. The exchange is the part of the ticker before the colon; a ticker without one is not counted.
- The row name drops the ticker NYU appends to it (`ABN Amro Bank N.V. (ENXTAM:ABN)`), only when it is the row's own
  ticker, because the table has a Ticker column.
- `previewOf` keeps the first 20 rows (`PREVIEW_ROWS`) and the total, and sets page 1 of 1.

## The loader (`+page.server.ts`)

- Query values are read through `pageParams(locals.interactive, url)`. An anonymous request reads an empty query, so
  what is cached never depends on who asked first.
- Text parameters are cut to 100 characters. `sic` is used only when it is exactly four digits. `page` is read with
  `Number.parseInt`.
- An interactive request gets the full result; an anonymous one gets `previewOf(result)` and `preview: true`.
- It also returns the industry list, the regions, the sectors sorted by name, `unknownIndustry` (an industry that is not
  in the list), `sicTitle` (the title from `crosswalk.json`'s `sicTitles`, empty when there is none) and `generated`.
- The loader sets `cache-control: public, s-maxage=86400, stale-while-revalidate=86400` on every response. Hooks
  replace it with `private, no-store` for an interactive request.

## The page (`+page.svelte`)

- A lede, then, when interactive, a form with Industry, Sector, Region and Country selects, a search box (Name or
  ticker, at most 100 characters) and *Show*. A hidden field keeps an active SIC filter. *Reset filters* appears when
  any filter is set. Anonymous visitors see `LoginPrompt` (return path `/companies`) instead of the form.
- A note names an active SIC code, with its title when there is one, and links to the list without it.
- The status line says how many companies match and, when there are some, how many industries, sectors, regions, sub
  groups and exchanges they span, with singular and plural wording, and "Page n of m" when there is more than one page.
  An unknown industry shows "Unknown industry" instead. Anonymous visitors also read "Showing the first 20 companies."
- The table has Company, Ticker, SIC, Industry, Sector, Region and Country, and Financials when interactive.
  - Industry, sector, region, country and SIC are links to the same list narrowed to that value (`narrowHref`, which
    returns to page 1) for an interactive visitor, and plain text for an anonymous one.
  - Each industry has a *multiples* link to `/?i=<industry>`, interactive only.
  - The pager (`pageHref`) keeps the filters and has *Previous* and *Next*.
- A footer names the NYU source and the build date, and says that the industry shown is the one NYU assigns.
- The Explore side menu comes from the `(explore)` layout. `/companies` is in `RETURN_PATHS` (`src/lib/return-path.ts`),
  so a login from here returns here with its query, and in `ACCESS_PAGES` (`src/lib/server/page-access.ts`), so a signed-in
  person needs the grant for it (ADR-015, `2026-12-08-page-access-design.md`).

## Quote links (`src/lib/quote.ts`)

`quoteLink(ticker, name)` gives the link in the Ticker column and a small label (`YF` or `GF`, with "search" for a
search page). It tries, in order:

1. Yahoo Finance's quote page, when `yahooQuote` (`src/lib/yahoo.ts`) maps the ticker to a Yahoo symbol.
2. Google Finance, for the exchanges in `GOOGLE` (`BSE`, `KLSE`, `BASE`, `NSEL`, `ICSE`), when the symbol is letters,
   digits, `.`, `&` or `-`.
3. A Yahoo search page (`yahooSearch`); numeric BSE codes are searched by company name.
4. Nothing, for a ticker without a symbol.

The link opens in a new tab (`rel="noopener noreferrer"`). No quote is fetched; the page links out only.

## The Financials button (`financialsLink`, `fmpSymbol`)

- A US company on NASDAQ (`NasdaqGS`, `NasdaqGM`, `NasdaqCM`), `NYSE` or `NYSEAM` links to
  `/financials?symbol=<FMP symbol>`. The symbol is the ticker after the colon with `.` written as `-` (`BRK.B` becomes
  `BRK-B`), and must pass `parseSymbol`.
- A US row on any other exchange (OTC and the like) has no button.
- A non-US row links to `/financials?symbol=<Yahoo symbol>&source=yahoo` when `yahooSymbol` maps its ticker and the
  symbol passes `parseSymbol`; otherwise it has none. A symbol the Financials page would refuse (for example one with
  an ampersand) gives no button.
- The button is in the table only for an interactive visitor. `/financials` itself is private (ADR-014); a visitor who is
  not signed in lands on its login and returns to the ticker (`docs/financials.md`).

## Caching

- `+page.server.ts` exports `config = isrConfig(process.env.ISR_BYPASS_TOKEN)`: ISR with a one-day expiration, the bypass
  token, and `allowQuery: ISR_ALLOW_QUERY`. Without a usable token (32 characters or more) ISR is off.
- `q`, `industry`, `sic`, `country`, `region`, `sector` and `page` are in `ISR_ALLOW_QUERY`, because Vercel drops any
  other parameter, even for a logged-in request. A new filter on this page must be added there too.
- An anonymous request ignores every parameter, so the cached copy is the first 20 companies whatever the URL says.
- A request is interactive only with a valid session, the matching bypass cookie, a page the person may use, and no
  `x-prerender-revalidate` header. Hooks set `Cache-Control: private, no-store` on an interactive response, and on every
  response when the token is unusable. A signed-in person without access to the page gets the anonymous view.
- `static/robots.txt` disallows crawlers.

## Testing

- `src/lib/companies.test.ts`: the filters, the counts, paging, the symbol and link rules, the preview and the link
  builders, on a small fixture.
- `src/routes/(explore)/companies/page.server.test.ts`: the loader against the real file, anonymous and interactive, and the
  page rendered from what it returns.
- `src/lib/companies-build.test.ts`: `build-companies.ts` run on a small workbook in a temporary directory.
- `src/lib/quote.test.ts`: the quote link order.
- `src/lib/data.test.ts`: the shape and indexes of the generated `companies.json`.
- `src/lib/server/access.test.ts` and `src/hooks.server.test.ts`: the cache config, the query rule and the headers.

## Out of scope

- Prices or any per-company numbers on this page; the list is names and classifications only.
- Fetching quotes. The page links to Yahoo or Google and makes no request itself.
- Re-deriving a company's industry from its SIC code (`docs/crosswalk.md` covers the SIC-to-industry hops on
  `/classification`).
- Sorting the table, or exporting it.

## Behaviour

Each statement cites the Vitest tests that prove it (jan-ru/control-tower ADR-0016), as `file::describe::test`.

- With no filter the list is every company in name order, with the industry, country, region and sector names looked up
  from the dictionaries.
  `src/lib/companies.test.ts::queryCompanies::returns every company, in order, when no filter is set`
- A company is kept when it matches the industry and the exact four-digit SIC code.
  `src/lib/companies.test.ts::queryCompanies::filters by industry and by SIC code`
- Search words must all occur, in any case, in the name or the ticker.
  `src/lib/companies.test.ts::queryCompanies::matches search words against name or ticker, case-insensitively`
- Region and sector filter alone and together with the others, and an unknown value matches nothing.
  `src/lib/companies.test.ts::queryCompanies::filters by region and by sector, alone and together with the other filters`
  `src/lib/companies.test.ts::queryCompanies::matches nothing for an unknown industry or country`
- The country filter narrows the rows but not the country list, which counts the matches of the other filters.
  `src/lib/companies.test.ts::queryCompanies::filters by country but keeps the country counts of the other filters`
- The status line counts the distinct industries, sectors, regions, sub groups and exchanges among the matches, and a
  ticker without an exchange is not an exchange.
  `src/lib/companies.test.ts::queryCompanies::counts the distinct industries, sectors, regions, sub groups and exchanges among the matches`
  `src/lib/companies.test.ts::queryCompanies::does not count a ticker without an exchange as one`
- Results are paged by 50 and the page number is clamped, a non-number becoming page 1.
  `src/lib/companies.test.ts::queryCompanies::pages the results and clamps the page number`
- The row name loses the ticker NYU appends to it, only when it is the row's own ticker.
  `src/lib/companies.test.ts::displayName::drops the ticker NYU appends to the name, only when it matches`
  `src/lib/companies.test.ts::displayName::is applied to the rows`
- The preview is the first 20 rows as one page, with the real total.
  `src/lib/companies.test.ts::previewOf::keeps the first 20 rows as a single page and the total`
- Anonymous visitors get the first 20 unfiltered rows whatever the query says; a signed-in request keeps the filters and
  the paging.
  `src/routes/(explore)/companies/page.server.test.ts::companies loader::gives anonymous visitors the first 20 unfiltered rows, whatever the query says`
  `src/routes/(explore)/companies/page.server.test.ts::companies loader::keeps the full interactive behaviour for logged-in requests`
- An anonymous request reads an empty query, so the cached view never depends on the first requester.
  `src/lib/server/access.test.ts::pageParams::hands the real query to interactive requests`
  `src/lib/server/access.test.ts::pageParams::hands an empty query to anonymous requests`
- A US exchange listing links to FMP with the share class written the FMP way, and an OTC, non-US or malformed ticker
  has no FMP symbol.
  `src/lib/companies.test.ts::fmpSymbol::returns the FMP ticker for US exchange listings`
  `src/lib/companies.test.ts::fmpSymbol::writes share classes the FMP way (dash, not dot)`
  `src/lib/companies.test.ts::fmpSymbol::has no symbol for OTC and for non-US exchanges, even when the country is the United States`
  `src/lib/companies.test.ts::fmpSymbol::has no symbol outside the United States`
  `src/lib/companies.test.ts::fmpSymbol::has no symbol for malformed tickers`
- The Financials button goes to FMP for US exchange listings and to Yahoo for mappable non-US rows, and US OTC and
  unmappable rows get none.
  `src/lib/companies.test.ts::financialsLink::links US exchange listings to FMP`
  `src/lib/companies.test.ts::financialsLink::links mappable non-US rows to Yahoo`
  `src/lib/companies.test.ts::financialsLink::gives US OTC and other unmappable rows no link`
- A symbol the Financials page would refuse gives no button, and a foreign company on a US exchange keeps its Yahoo
  request.
  `src/lib/companies.test.ts::financialsLink::gives no link when the symbol would not pass the financials page (for example an ampersand)`
  `src/lib/companies.test.ts::financialsLink::keeps a US-style symbol with a request for Yahoo for foreign companies listed on a US exchange`
- The ticker links to Yahoo Finance first, then Google Finance for the exchanges Yahoo lacks, then a Yahoo search flagged
  as a search, and to nothing without a ticker.
  `src/lib/quote.test.ts::quoteLink::prefers Yahoo Finance`
  `src/lib/quote.test.ts::quoteLink::uses Google Finance where Yahoo has no listing`
  `src/lib/quote.test.ts::quoteLink::falls back to a Yahoo search, flagged as a search`
  `src/lib/quote.test.ts::quoteLink::returns null without a ticker`
- Clicking a cell narrows the list and returns to page 1, the pager keeps the filters, and the counts are written with
  separators and the right singular or plural.
  `src/lib/companies.test.ts::the companies page links::isFiltered is true when any filter is set`
  `src/lib/companies.test.ts::the companies page links::narrowHref adds or changes one filter and drops the empty ones`
  `src/lib/companies.test.ts::the companies page links::pageHref keeps the filters, adds page from 2 and can leave one out`
  `src/lib/companies.test.ts::the companies page links::countOf writes the number with separators and the matching word`
- `companies.json` has more than 40,000 companies, every row has a name, a SIC code of four digits or none, and indexes
  that exist, and no lookup list repeats an entry.
  `src/lib/data.test.ts::companies.json::has a plausible number of companies`
  `src/lib/data.test.ts::companies.json::has well-formed rows with indices that exist`
  `src/lib/data.test.ts::companies.json::has no duplicate dictionary entries`
- ISR is on for the page for a usable token, for one day, with the page's filter parameters allowed through, and off
  without a token.
  `src/lib/server/access.test.ts::isrConfig::turns ISR on for a usable token, one day, keying only on the SvelteKit data-request parameters`
  `src/lib/server/access.test.ts::isrConfig::turns ISR off without a usable token`
- An interactive request is private and uncached, while a session without the bypass cookie stays anonymous and keeps the
  loader's public header.
  `src/hooks.server.test.ts::handle::treats a session plus the matching bypass cookie as interactive and private`
  `src/hooks.server.test.ts::handle::keeps a session without the bypass cookie anonymous and leaves the loader header`
- A login from `/companies` returns to it with its query.
  `src/lib/return-path.test.ts::returnPath::keeps the query string of an allow-listed page`
  `src/lib/return-path.test.ts::loginHref and logoutAction::carry an allow-listed page back`
- `build-companies.ts` turns the NYU sheet into the dictionary-coded file described above.
  `src/lib/companies-build.test.ts::build-companies::dictionary-codes the sheet into companies.json, sorted by name, with cleaned text and SIC codes`
  `src/lib/companies-build.test.ts::build-companies::fails without a "By industry" sheet`
- The page shows the login prompt, the filter form, the reset button, the SIC note, the status line, the *multiples*
  links and the pager as described above.
  `src/routes/(explore)/companies/page.server.test.ts::companies page::shows anonymous visitors the login prompt instead of the form, with plain cells and no multiples links`
  `src/routes/(explore)/companies/page.server.test.ts::companies page::gives the form, and Reset filters only once a filter is set`
  `src/routes/(explore)/companies/page.server.test.ts::companies page::names an active SIC code with its title, keeps it in the form and links to the list without it`
  `src/routes/(explore)/companies/page.server.test.ts::companies page::writes the status line with the counts and the page, or says the industry is unknown`
  `src/routes/(explore)/companies/page.server.test.ts::companies page::links each industry to its multiples, and pages with Next and Previous that keep the filters`
