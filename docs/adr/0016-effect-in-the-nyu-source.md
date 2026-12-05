---
status: Accepted
date: 2026-12-05
decision-makers: Jan-Ru Muller (sole maintainer)
---
# ADR-016: Extend Effect to the NYU workbook source

- **Accepted:** 2026-12-05, with the pull request for #240. Extends [ADR-013](0013-effect-in-every-source.md): its rules
  are unchanged, and its list of files that may import Effect gains `nyu.ts`.
- **Component:** `src/lib/server/nyu.ts`, `http.ts`, `compare.ts`, `effect-boundary.test.ts`

## Context

ADR-013 moved FMP, Yahoo and Eulerpool onto Effect so that error-handling mistakes, above all passing upstream text on,
fail at compile time rather than in review. The NYU Stern workbooks, the source of the public Multiples page, stayed
in plain TypeScript, and had exactly that gap:

- `fetchWorkbook` threw plain errors whose message held the URL (`NYU returned 503 for https://…`), and a fetch or
  SheetJS error passed through with its own text.
- `compare.ts` put that message into `comparison.errors`, and `layout.ts` onto the chart bar, so it was shown on the
  public home page, which is ISR-cached for anonymous visitors for a day.

The URL is NYU's public address, not a secret, so the harm was small. But it broke the rule that upstream text never
reaches a visitor, which is the rule ADR-013 makes the compiler enforce for the other sources.

## Decision

1. **`nyu.ts` may import Effect**, under every rule of ADR-013 decision 4: everything that can throw goes through
   `Effect.try` or `Effect.tryPromise`, imports are by subpath, and retries, layers, Effect's logger, `Config`,
   `Redacted` and its `Cache` stay unused.
2. **The download uses the shared failures of `http.ts`.** `fetchE` (with the shared timeout), a new `readBytesE` (the
   binary twin of `readBodyE`, with the same size cap), and `attempt` around `parseWorkbook`. NYU needs no key, so every
   status that is not a success is `Unavailable` with the message `NYU returned <status>` and the status as `detail`;
   `statusFailure`'s key and plan messages do not apply.
3. **The interface does not change.** `fetchWorkbook` keeps its promise signature and injectable `fetchFn`, and runs its
   program with `runSource`, so it rejects with a `SourceError`. `parseWorkbook` and `pickColumn` stay plain, throwing
   functions, and their tests are unchanged.
4. **One message boundary, in `compare.ts`.** A visitor reads a `SourceError`'s message, which is fixed text by
   construction, or `the NYU file could not be loaded` for anything else. A missing column keeps its message: it names
   a column from our own catalog, not upstream text.
5. **NYU failures are logged like the other sources'**: `nyu_load_failed` carries `outcome` and `detail` for a
   `SourceError`, and `error_type` otherwise (`failureFields` in `events.ts`).

## Measurements

- **Cold import.** The Effect subpaths `nyu.ts` loads through `http.ts` (`effect/Effect`, `effect/Data`) take about
  47 ms cold, locally on Node 24 (median of seven runs), against about 102 ms for the five subpaths ADR-013 measured.
- **Bundle.** `effect` stays an external package. In the server build, `compare.js`, which the home page's loader
  imports, now imports it; before, only the `/financials` chunks did. The home page has its own `maxDuration`, so on
  Vercel it is likely a function of its own, which now also carries `effect`'s traced files (ADR-013 measured them at
  3,708 KiB).
- **The cold start on a preview is not measured.** The home page is ISR-cached, so a cold start reaches a visitor only
  when Vercel regenerates the page, about once a day per cached variant.

## Alternatives ruled out

- **Only replace the message in `compare.ts`.** A few lines and no Effect on public pages. It fixes today's leak but
  not the next one an agent writes, which is the reason ADR-013 chose typed failures.
- **Keep NYU out of Effect for the public pages' cold start.** The added import is smaller than on `/financials`, where
  ADR-013 found it acceptable, and the ISR cache keeps it off most requests.

## Consequences

- **All four external sources share one set of failures and one message boundary.**
- **Effect now loads on the public home page's server function** when it is regenerated. If a measurement shows a worse
  start than the local figure suggests, bundling `effect` (`ssr.noExternal`, ADR-013 decision 6) stays the first lever.
- **The visible error text changes**: for example `Data unavailable: NYU returned 503` instead of the message with the
  URL.
- `effect-boundary.test.ts` lists `nyu.ts`; the Effect line in AGENTS.md names it.
