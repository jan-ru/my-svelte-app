# Industry classification (`/classification`, "Find Industry")

- **Date:** 2026-12-08
- **Status:** written after the fact; describes the code as it is at release 2026.12.08
- **Issues:** #132 (NACE), the crosswalk build in `docs/crosswalk.md`
- **Decision records:** ADR-003 (public pages, login unlocks), ADR-006 (typed generated JSON)

## Goal

Link Dutch and international industry codes to the NYU Stern (Damodaran) industries, in both directions, so that a
company known by its SBI or NACE code can be placed in a Damodaran industry, and an industry can be read back as the
SBI 2025 classes it most likely covers. The result is a guide, not an official mapping: every hop is many-to-many.

## Decisions

| Question | Decision |
|---|---|
| Data | One generated file, `src/lib/data/crosswalk.json` (`pnpm run build:crosswalk`), never edited by hand. The page reads it on the server only. |
| Chain | SBI 2025 → NACE Rev. 2.1 (same four digits) → NACE Rev. 2 / SBI 2008 → ISIC Rev. 4 → ISIC Rev. 3.1 → NAICS 2002 → SIC 1987 → Damodaran industry. |
| Weights | Forward: company counts per Damodaran industry over every SIC code reached. Reverse: an industry's companies, split evenly at every one-to-many hop. |
| Who may search | Signed-in people with access to `/classification`. Anonymous visitors see the cached page with both tabs and the explanations, and a login prompt in place of the search. |
| Caching | ISR for anonymous visitors (`public, s-maxage=86400, stale-while-revalidate=86400`). Only `dir` is a public query key. |
| Pure code | All of it in `src/lib/crosswalk.ts`; the loader only reads the query and calls it. |

## The query (`+page.server.ts`)

- Read through `pageParams(locals.interactive, url, ['dir'])`: an anonymous request sees only `dir`, so `q`, `code`
  and `industry` are ignored and the cached copy never depends on the first visitor.
- `q` (the search) is cut to 100 characters, `code` to 10, `industry` to 100.
- `dir` is `reverse` when asked for, or when an `industry` is given; otherwise `forward`.

## Code to industry (forward)

- **Search SBI 2025** (`searchSbi`): by code or by words of the English or Dutch title, at most 20 results (`MAX_RESULTS`),
  best first, then by code. The rank (`matchRank`), lower is better:
  0. the exact code (a dot is ignored, so "64.19" finds 6419);
  1. a code prefix;
  2. the phrase in the English title, before any "except" clause;
  3. every word there;
  4. every word anywhere in the English or Dutch title.
- **Search NACE Rev. 2** (`searchNace2`): the same ranking over NACE Rev. 2 (= SBI 2008) codes and their Dutch titles,
  each hit listing the SBI 2025 classes it corresponds to, so every trace still starts from SBI 2025.
- **Trace** (`trace`, `traceClasses`): a section letter or a 2 to 4-digit code expands to its four-digit classes
  (unknown codes give no trace), then follows each hop, de-duplicating codes. Damodaran industries are ranked by
  company count, then name; each has its share of the total.
- **SIC group codes** in the company list that are not real SIC codes (such as 6020) count for the real codes in the
  same three-digit group that were reached, split evenly.
- **Shown:** a one-line chain summary with the number of codes at each step, NACE Rev. 2.1 and Rev. 2 side by side, the
  top 8 industries with a share of at least 0.1% (the rest behind *Show all*), and a confidence label from the best
  share: *clear match* at 60% or more, *mixed match* at 35% or more, otherwise *weak match*.
- **Links:** each industry to its multiples on the home page (`/?i=<industry>`), each SIC code to `/companies?sic=<code>`.
- Case mode on the Valuation page reuses `traceClasses` for a KvK extract's activities.

## Industry to code (reverse)

- **Pick** one of the Damodaran industries found in the data (`industries`, sorted).
- **Walk back** (`reverseTrace`): start from the SIC codes of the industry's companies, each weighted by its share of
  them (a group code spread over its real codes), then hop SIC → NAICS → ISIC 3.1 → ISIC 4 → NACE Rev. 2 → SBI 2025,
  splitting each node's weight evenly over its targets. Weight with nowhere to go drops out.
- **Shown:** the industry's SIC codes with company counts (each linking to `/companies?sic=`), a *list companies* link,
  the share of companies that could be followed to SBI 2025, and the top 25 SBI 2025 classes (`MAX_REVERSE`) ranked
  by share, rescaled so the followed shares add up to 100%. An unknown industry gives no result.

## Formatting

- Shares: one decimal (`12.5%`); a positive share that would round to 0.0% is `<0.1%`.
- Company counts can be fractional (split group codes): under 10 and not whole they keep one decimal (`0.5`),
  otherwise they are rounded with thousands separators.

## Testing

- `crosswalk.test.ts`: search by code prefix (with or without a dot) and by words; the ranking order; traces for a
  class, a division and a section; SIC group codes in both directions; reverse shares, the followed fraction and
  dropped weight; `formatShare`.
- `routes/(explore)/classification/page.server.test.ts`: anonymous requests ignore search, code and industry; the
  reverse tab; NACE results only for signed-in requests.
- `data.test.ts` (`crosswalk.json`): the committed file has the declared shape.

## Out of scope

- An official NACE Rev. 2 to ISIC Rev. 4 correspondence (the build matches by code, see `docs/crosswalk.md`).
- English NACE Rev. 2 titles.
- The `/companies` list itself, which has no spec yet.
