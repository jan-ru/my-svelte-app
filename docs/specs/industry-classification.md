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

## Behaviour

Each statement cites the Vitest tests that prove it (jan-ru/control-tower ADR-0016), as `file::describe::test`.

- An anonymous request ignores `q`, `code` and `industry`; only `dir` is read.
  `src/routes/(explore)/classification/page.server.test.ts::classification loader::ignores search, code and industry for anonymous visitors`
- The reverse tab opens when asked for, or for a signed-in industry lookup.
  `src/routes/(explore)/classification/page.server.test.ts::classification loader::opens the reverse tab for anyone who asks, and for a logged-in industry lookup`
- A signed-in request searches SBI 2025, and NACE Rev. 2; an anonymous one never gets NACE results.
  `src/routes/(explore)/classification/page.server.test.ts::classification loader::searches for logged-in requests`
  `src/routes/(explore)/classification/page.server.test.ts::classification loader::finds NACE Rev. 2 codes for logged-in requests, never for anonymous ones`
- SBI 2025 is searched by code prefix, with or without a dot, and by all words of the English or Dutch title; an empty
  or unmatched query finds nothing.
  `src/lib/crosswalk.test.ts::searchSbi::matches by code prefix, with or without a dot`
  `src/lib/crosswalk.test.ts::searchSbi::matches all words in the English or Dutch title, case-insensitively`
  `src/lib/crosswalk.test.ts::searchSbi::returns nothing for an empty or unmatched query`
- Results rank the exact code, a code prefix, the phrase, all words, then words in an "except" clause.
  `src/lib/crosswalk.test.ts::search ranking::ranks the exact code, a code prefix, the phrase, all words, then words in an "except" clause`
  `src/lib/crosswalk.test.ts::search ranking::puts the best match first and keeps the SBI level`
- NACE Rev. 2 is found by code or by words of its Dutch title, and leads to its SBI 2025 classes.
  `src/lib/crosswalk.test.ts::NACE (#132)::finds a NACE Rev. 2 class by code, with or without the dot, and leads to its SBI 2025 classes`
  `src/lib/crosswalk.test.ts::NACE (#132)::finds it by words of its Dutch title, and nothing for an empty query`
- A trace follows a class through every hop and ranks the Damodaran industries; a division or section expands to its
  classes, shared codes once; an unknown code gives no trace.
  `src/lib/crosswalk.test.ts::trace::follows one class through every hop and aggregates Damodaran industries`
  `src/lib/crosswalk.test.ts::trace::expands a division to its classes and de-duplicates shared codes`
  `src/lib/crosswalk.test.ts::trace::expands a section letter to its classes`
  `src/lib/crosswalk.test.ts::trace::returns null for an unknown code`
- A trace shows NACE Rev. 2.1 and Rev. 2 side by side, writes codes as NACE does, and summarises the chain in order.
  `src/lib/crosswalk.test.ts::NACE (#132)::puts both revisions side by side in a trace, with the Rev. 2 titles`
  `src/lib/crosswalk.test.ts::NACE (#132)::writes a code as NACE does`
  `src/lib/crosswalk.test.ts::NACE (#132)::lists the chain in order, from SBI 2025 to the Damodaran industry, with a hop between every two`
  `src/lib/crosswalk.test.ts::industry matches::summarises the chain with the codes reached at each step`
- A SIC group code counts for the real codes it stands for, forward and backward.
  `src/lib/crosswalk.test.ts::SIC group codes::counts a group code for the real codes it stands for, going forward`
  `src/lib/crosswalk.test.ts::SIC group codes::follows a group code through its real codes, going backwards`
- The top matches are shown and the rest and the tiny ones folded away; the best match is labelled clear, mixed or
  weak.
  `src/lib/crosswalk.test.ts::industry matches::shows the top matches and folds the rest and the tiny ones away`
  `src/lib/crosswalk.test.ts::industry matches::labels how clear the best match is`
- The industries to pick from are each Damodaran industry once, sorted.
  `src/lib/crosswalk.test.ts::industries::lists each Damodaran industry once, sorted`
- The reverse walk lists the industry's SIC codes with company counts and ranks SBI 2025 classes by share, splitting
  evenly at one-to-many hops; an unknown industry gives no result.
  `src/lib/crosswalk.test.ts::reverseTrace::lists the industry SIC codes with company counts`
  `src/lib/crosswalk.test.ts::reverseTrace::ranks SBI 2025 classes by share, splitting evenly at one-to-many hops`
  `src/lib/crosswalk.test.ts::reverseTrace::returns null for an unknown industry`
- Weight that cannot be followed drops out; the followed fraction is reported and the shares rescaled to it.
  `src/lib/crosswalk.test.ts::reverseTrace::reports the fraction that could not be followed and rescales the shares`
  `src/lib/crosswalk.test.ts::reverseTrace::drops weight that cannot be followed to an SBI class`
- Shares have one decimal; tiny shares and fractional counts are formatted without misleading zeros.
  `src/lib/crosswalk.test.ts::formatShare::shows a share as a percentage with one decimal`
  `src/lib/crosswalk.test.ts::industry matches::formats tiny shares and fractional counts without misleading zeros`
- The committed `crosswalk.json` has every table filled in, links every SBI class to NACE, and lists real industries
  that the company list uses too.
  `src/lib/data.test.ts::crosswalk.json::has every table filled in`
  `src/lib/data.test.ts::crosswalk.json::links every SBI class to NACE codes`
  `src/lib/data.test.ts::crosswalk.json::lists real industries with positive company counts`
  `src/lib/data.test.ts::crosswalk.json::uses the same industries as the company list`

## Out of scope

- An official NACE Rev. 2 to ISIC Rev. 4 correspondence (the build matches by code, see `docs/crosswalk.md`).
- English NACE Rev. 2 titles.
- The `/companies` list itself, which has no spec yet.
