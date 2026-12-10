# Valuation by multiples (`/financials/valuation`)

- **Date:** 2026-12-08
- **Status:** written after the fact; describes the code as it is at release 2026.12.08
- **Issues:** #75 to #78 (the page), #203 (case mode), #205 (peer group)
- **Decision record:** ADR-008

## Goal

Value one company with multiples, the way the football-field slide in a valuation report does: per multiple, a range of
equity values taken from hand-picked peers, beside the Damodaran sector value, with the average of the midpoints.

This spec covers the valuation itself: the company, the peers, the maths and the URL. Case mode (#203), the country set,
the peer-group screen (#205) and Eulerpool's panel are listed under "Out of scope" and described in `docs/financials.md`.

## Decisions

| Question | Decision |
|---|---|
| Who may use it | Only a signed-in person whose `PAGE_ACCESS` grants `/financials/valuation` (ADR-014, ADR-015). Always `Cache-Control: private, no-store`. |
| The company | A listed ticker (`symbol`), or a private company from an uploaded Excel template (`co`). `co` wins when both are present. |
| Peers | Picked by hand, at most 8 (`MAX_PEERS`). FMP's peer list is only offered as suggestions. |
| Multiples | At most 4 (`MAX_SELECTION`) from the home page's catalog; default EV/EBITDA, EV/Sales and trailing P/E. |
| Range | The company figure times the peers' 25th to 75th percentile, the median as midpoint; minus net debt for an EV multiple. |
| Sector | Damodaran's value for the chosen region and industry, shown as its own row and marker, never mixed into the peers. |
| Currency | The company's own; no conversion. |
| State | Everything is in the URL (ADR-002). The server stores nothing; an uploaded template is read once. |

## The company's figures (`valuation/figures.ts`)

- **Listed:** actual years come from the annual income statement and balance sheet, oldest first. Each figure takes the
  first line name present, FMP's before Yahoo's: revenue (`revenue`, `totalRevenue`), EBITDA, EBIT (`ebit`,
  `operatingIncome`), net income, book equity (`totalStockholdersEquity`, `stockholdersEquity`).
- **Net debt** is the reported `netDebt`, else `totalDebt` minus `cashAndCashEquivalents`, else unknown. Invested
  capital is book equity plus net debt.
- **Forecast years** come from FMP's analyst estimates (the `…Avg` lines), only for years after the last actual year,
  and are fetched only when a forward multiple is selected.
- **Currency** is the statement's, else the profile's, else USD.
- Only the income statement is required. A failure there gives the source's failure message instead of a valuation;
  the profile, balance sheet and estimates fill in what they can.
- **Private:** the template (`valuation/template.ts`) gives the figures directly. The upload is refused above 1 MB
  (checked from `content-length` before the form is read, and again on the file), and when the encoded figures exceed
  4,000 characters. The result is sent on in the URL by a 303 redirect that keeps the rest of the page state.

## Which year a multiple uses (`BASIS` in `valuation/valuation.ts`)

| Multiple | Figure | Gives | Year |
|---|---|---|---|
| EV/EBITDA, EV/EBIT | EBITDA, EBIT | enterprise value | trailing |
| EV/Invested capital | invested capital | enterprise value | trailing |
| EV/Sales | revenue | enterprise value | trailing |
| P/E trailing, P/E current | net income | equity | trailing |
| P/E forward | net income | equity | forward |
| P/BV | book equity | equity | trailing |
| P/S | revenue | equity | trailing |

Trailing is the latest actual year; forward is the first forecast year. `BASIS` has exactly one entry per multiple in
the catalog.

## Peers

- A peer's multiples are computed here, not taken from a ratios endpoint: market cap (or market cap plus net debt for
  an EV multiple) divided by the peer's figure for the same year. So Yahoo peers (a ticker with a dot) work too.
- A multiple is missing when the figure is missing or not positive, the base is not positive, net debt is unknown (EV
  multiples), or there is no positive market cap.
- Each peer is loaded from the source its own ticker resolves to. A peer whose source key is not configured, that has
  no figures or no market cap, gets a row with a message saying why.
- Typed peers may be separated by commas or spaces; invalid tickers, duplicates and the company itself are dropped.

## The maths (`valuation/valuation.ts`, pure)

- **Quartiles:** the peers' values for a multiple, missing, zero, negative and non-finite ones left out, sorted;
  percentiles interpolate like Excel's `PERCENTILE.INC`. No usable values means no quartiles.
- **Manual band:** `lo.<id>` and `hi.<id>` replace the peer range for that multiple when both are positive numbers (a
  comma is read as the decimal mark). The order does not matter. Its midpoint is the middle of the band.
- **Equity value** for a multiple `m`: `m × figure`, minus net debt for an EV multiple. Low, mid and high use the band's
  low, the median (or the band's middle when there is none or the band is manual) and the band's high. The sector value
  goes through the same formula.
- **A method fails**, with a reason the page shows, when the multiple is unknown, the year has no figure, the figure is
  not positive, an EV multiple has no net debt, or there is neither a peer range nor a manual band.
- **Average:** the mean of the midpoints of the methods that succeeded; none when no method did.

## Page states (`server/valuation.ts`)

| State | When |
|---|---|
| `locked` | Not signed in, or signed in without access (the page then says to ask an administrator). |
| `unconfigured` | A listed company whose source needs a key that is not set. A private company needs no key. |
| `idle` | No ticker given. |
| `invalid` | A ticker that does not parse. |
| `ready` | Figures, peers, suggestions, sector values and the result. A sector failure keeps the valuation and says "The Damodaran sector values could not be loaded right now." |

## The URL (`valuation/nav.ts`)

`symbol` or `co`, `peer` (repeated), `m` (repeated; an empty `m` means none selected, not the default), `region`
(unknown falls back to `global`), `industry` (must be a known Damodaran industry of at most 100 characters),
`lo.<id>` and `hi.<id>` (only for selected multiples), `source`, and the case and country-set fields described in
`docs/financials.md`. `valuationHref` and `parseValuationNav` round-trip.

## Behaviour

Each statement cites the Vitest tests that prove it (jan-ru/control-tower ADR-0016), as `file::describe::test`.

### Figures

- Actual years come from FMP or Yahoo line names, oldest first, with later estimate years appended; without income
  years there are no figures.
  `src/lib/valuation/figures.test.ts::figuresFromStatements::builds actual years oldest first from FMP lines and appends later estimate years`
  `src/lib/valuation/figures.test.ts::figuresFromStatements::reads Yahoo line names and falls back to the given currency`
  `src/lib/valuation/figures.test.ts::figuresFromStatements::is null without income years`
- The currency is the statement's, else the given one, else USD; the balance sheet is optional.
  `src/lib/valuation/figures.test.ts::figuresFromStatements::defaults the currency to USD and works without a balance sheet`
- Net debt is the reported figure, else debt minus cash, else unknown.
  `src/lib/valuation/figures.test.ts::netDebtOf::prefers reported net debt, else debt minus cash, else null`
- A peer's multiple is EV or market cap divided by the figure the multiple uses; it is missing without net debt (EV
  multiples), figures, a positive market cap or a positive enterprise value.
  `src/lib/valuation/figures.test.ts::peerMultiples::divides EV or market cap by the figure each multiple uses`
  `src/lib/valuation/figures.test.ts::peerMultiples::has no EV multiples without net debt, and none at all without figures or a positive market cap`
  `src/lib/valuation/figures.test.ts::peerMultiples::has no EV multiple when the enterprise value is not positive`

### Which year, and the maths

- `BASIS` has exactly one entry per multiple in the catalog; trailing takes the latest actual year, forward the first
  forecast year.
  `src/lib/valuation/valuation.test.ts::BASIS::has an entry for every multiple in the catalog and nothing else`
  `src/lib/valuation/valuation.test.ts::pickYear::takes the latest actual year for trailing and the first forecast year for forward`
  `src/lib/valuation/valuation.test.ts::pickYear::is undefined when there is no such year`
- Percentiles interpolate like `PERCENTILE.INC`; missing, zero, negative and non-finite multiples are dropped first,
  and no usable values means no quartiles.
  `src/lib/valuation/valuation.test.ts::percentile::interpolates like PERCENTILE.INC`
  `src/lib/valuation/valuation.test.ts::percentile::is null for no values`
  `src/lib/valuation/valuation.test.ts::percentile::returns the one value of a single-value list`
  `src/lib/valuation/valuation.test.ts::benchmark::drops missing, zero, negative and non-finite multiples before taking quartiles`
  `src/lib/valuation/valuation.test.ts::benchmark::has no quartiles without peers and ignores an unusable sector value`
- An EV multiple's band becomes equity values by subtracting net debt; an equity multiple applies to its year
  directly.
  `src/lib/valuation/valuation.test.ts::valueMethod::turns an EV multiple band into equity values by subtracting net debt`
  `src/lib/valuation/valuation.test.ts::valueMethod::applies an equity multiple to the forward year without the net debt bridge`
- A manual band, in either order, replaces the peer range and works without peers; its midpoint is the band's middle,
  as it is when the median is missing.
  `src/lib/valuation/valuation.test.ts::valueMethod::uses a manual band, in either order, with its midpoint`
  `src/lib/valuation/valuation.test.ts::valueMethod::accepts a manual band when there are no peers`
  `src/lib/valuation/valuation.test.ts::valueMethod::falls back to the band midpoint when the median is missing`
- A method without peers or a band fails with a reason; methods are labelled by catalog id, an unknown one by its id.
  `src/lib/valuation/valuation.test.ts::valueMethod::reports no-band without peers or an override, and labels by catalog id`
  `src/lib/valuation/valuation.test.ts::valueMethod::labels an unknown multiple by its id`
- Each selected multiple is valued in order, with its own override, and the average is the mean of the midpoints that
  exist; none when no method has a range.
  `src/lib/valuation/valuation.test.ts::valuationView::values each selected multiple in order and averages the midpoints that exist`
  `src/lib/valuation/valuation.test.ts::valuationView::applies overrides per multiple`
  `src/lib/valuation/valuation.test.ts::valuationView::has no average when no method has a range`

### Page states and peers

- The page is `locked` without a session, `unconfigured` for an FMP ticker without a key (not for Yahoo), `idle`
  without a ticker and `invalid` for a bad one.
  `src/lib/server/valuation.test.ts::loadValuation states::is locked without a session`
  `src/lib/server/valuation.test.ts::loadValuation states::is unconfigured for an FMP ticker without a key, but not for a Yahoo ticker`
  `src/lib/server/valuation.test.ts::loadValuation states::is idle without a ticker and invalid for a bad one`
- `ready` values the company against the picked peers and the sector, applying manual bands from the URL.
  `src/lib/server/valuation.test.ts::loadValuation ready::values the company against the picked peers and the sector`
  `src/lib/server/valuation.test.ts::loadValuation ready::applies manual bands from the URL`
- Analyst estimates are fetched only when a forward multiple is selected.
  `src/lib/server/valuation.test.ts::loadValuation ready::fetches analyst estimates only when a forward multiple is selected`
- Each peer loads from its own source; a peer without multiples, or whose source key is missing, says why.
  `src/lib/server/valuation.test.ts::loadValuation ready::explains peers without multiples`
  `src/lib/server/valuation.test.ts::loadValuation ready::needs the FMP key for a US peer even when the company comes from Yahoo`
  `src/lib/server/valuation.test.ts::loadValuation with Eulerpool::says which key is missing for a peer`
- A sector failure is reported and the valuation kept; without an industry the sector is skipped.
  `src/lib/server/valuation.test.ts::loadValuation ready::reports a sector failure and skips the sector without an industry`
- A private company uses the uploaded figures, needs no ticker or key, and gets no suggestions.
  `src/lib/server/valuation.test.ts::loadValuation for a private company::uses the uploaded figures, needs no ticker or key, and offers no suggestions`
- Eulerpool, when asked, supplies the company and peers with its own key; its estimates are shown beside the valuation
  and never change it.
  `src/lib/server/valuation.test.ts::loadValuation with Eulerpool::takes the company and its peers from Eulerpool when asked, with its own key`
  `src/lib/server/valuation.test.ts::loadValuation with Eulerpool::is unconfigured without the Eulerpool key, whatever FMP has`
  `src/lib/server/valuation.test.ts::loadValuation insight::leaves the valuation itself unchanged`
  `src/lib/server/valuation.test.ts::loadValuation insight::keeps the valuation when Eulerpool fails`

### The URL

- An empty query gives the defaults; a full query is read back; `valuationHref` and `parseValuationNav` round-trip.
  `src/lib/valuation/nav.test.ts::parseValuationNav::has defaults for an empty query`
  `src/lib/valuation/nav.test.ts::parseValuationNav::reads a full query`
  `src/lib/valuation/nav.test.ts::valuationHref::round-trips through parseValuationNav`
- Typed peers drop invalid tickers, duplicates and the company itself, and are capped.
  `src/lib/valuation/nav.test.ts::parseValuationNav::splits typed peers, drops invalid ones, duplicates and the company itself, and caps the list`
- An empty `m` means no multiple selected, not the default; the selection is capped at four.
  `src/lib/valuation/nav.test.ts::parseValuationNav::keeps an explicitly empty multiple list and caps the selection at four`
  `src/lib/valuation/nav.test.ts::valuationHref::writes an empty multiple list so it is not read back as the default`
- An unknown region, industry or source, or an invalid ticker, falls back to the default.
  `src/lib/valuation/nav.test.ts::parseValuationNav::falls back for an unknown region, industry, source and an invalid ticker`
- `lo.<id>` and `hi.<id>` are read for selected multiples, a comma as decimal mark.
  `src/lib/valuation/nav.test.ts::manual bands::reads lo.<id> and hi.<id> for selected multiples, with a comma as decimal mark`
- `co` replaces the ticker for a private company; a broken one is ignored.
  `src/lib/valuation/nav.test.ts::private company in the URL::reads co and writes it in place of the ticker`
  `src/lib/valuation/nav.test.ts::private company in the URL::ignores a broken co`

### The route

- The page is never cached, and passes the parsed state and the key to the loader.
  `src/routes/financials/valuation/page.server.test.ts::valuation load::is never cached and passes the parsed state and the key to the loader`
- An upload is refused without a session, without a file, above 1 MB, and when the body declares a large size before
  the form is read; a template it cannot read is explained.
  `src/routes/financials/valuation/page.server.test.ts::upload action::refuses a visitor without a session, a missing file and an oversized one`
  `src/routes/financials/valuation/page.server.test.ts::upload action::refuses a body that declares a large size before reading the form`
  `src/routes/financials/valuation/page.server.test.ts::upload action::explains a template it cannot read`
- An upload's figures go on in the URL by a redirect that keeps the rest of the page state.
  `src/routes/financials/valuation/page.server.test.ts::upload action::sends the figures on in the URL and keeps the rest of the page state`
  `src/lib/valuation/nav.test.ts::uploadAction::keeps the rest of the state and drops the company and symbol`
- The template is served privately to a signed-in visitor, and refused otherwise.
  `src/routes/financials/valuation/page.server.test.ts::template download::serves the xlsx to a logged-in visitor, privately`
  `src/routes/financials/valuation/page.server.test.ts::template download::refuses a visitor without a session`
- An upload whose encoded figures exceed 4,000 characters is refused.
  `src/routes/financials/valuation/page.server.test.ts::upload action::refuses figures whose encoding is longer than MAX_ENCODED, and takes them at exactly that length`

## Out of scope

- Case mode from a KvK extract (#203), the custom country set, the peer-group screen (#205) and Eulerpool's fair value
  panel: each could have its own spec.
- A DCF valuation, planned as a separate page.
- Currency conversion between the company and its peers.
