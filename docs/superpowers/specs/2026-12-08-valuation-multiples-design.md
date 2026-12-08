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

## Testing

- `valuation/valuation.test.ts`: `BASIS` matches the catalog; `PERCENTILE.INC` interpolation; unusable values dropped;
  EV and equity methods; manual bands in either order; every failure reason; the average.
- `valuation/figures.test.ts`: net debt fallbacks; FMP and Yahoo line names; forecast years; currency default; peer
  multiples and when they are missing.
- `valuation/nav.test.ts`: defaults, caps, the empty multiple list, manual bands, `co`, round-trips.
- `server/valuation.test.ts`: every page state, peers per source and key, estimates only for forward multiples, sector
  failure, private company.
- `routes/financials/valuation/page.server.test.ts`: never cached, upload size and content checks, the redirect keeps
  the page state.

## Out of scope

- Case mode from a KvK extract (#203), the custom country set, the peer-group screen (#205) and Eulerpool's fair value
  panel: each could have its own spec.
- A DCF valuation, planned as a separate page.
- Currency conversion between the company and its peers.
