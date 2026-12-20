# Data sources: FMP, Yahoo, Eulerpool and the NYU download

Paths: `src/lib/server/fmp.ts`, `fmp-info.ts`, `yahoo.ts`, `yahoo-parse.ts`, `eulerpool.ts`, `eulerpool-parse.ts`, `nyu.ts`,
`http.ts`, `coerce.ts`, `source-error.ts`, `source-call.ts`, `cache.ts`, `insight.ts`, `providers/`; `src/lib/yahoo.ts`,
`src/lib/safe-url.ts`, `src/lib/insight.ts`

- **Decision records:** ADR-005 (a view never mixes sources), ADR-012 (superseded), ADR-013 and ADR-016 (Effect in the
  source modules), ADR-004 (`/financials` is private)

## Goal

Fetch company data from three outside sources, and the Damodaran workbooks from NYU, so that a failure never shows a
visitor anything the upstream said, never logs a key, a URL or a ticker, and never lets one source's code lean on
another's. Callers see plain promises and one error type, `SourceError`; Effect stays inside the source modules.

## Decisions

| Question | Decision |
|---|---|
| Which sources | FMP, Yahoo Finance (the unofficial `yahoo-finance2` package) and Eulerpool for company data; NYU Stern for the Damodaran workbooks. |
| What callers see | Promise functions with an injectable `fetchFn` or `client`, and `SourceError` (`kind`, safe `message`, log-only `detail`). |
| Where Effect is used | Only in the source modules listed in `effect-boundary.test.ts` (ADR-013, ADR-016). Each exported fetcher runs its program with `runSource` or `runSourceOr` at its own edge. |
| Failure kinds | `config`, `plan`, `limit`, `unavailable`; one tagged failure each in `http.ts`, plus `NotFound` (an answer, not a failure) and `Unexpected` (a parser's own `SourceError`). |
| Upstream text | Never reaches `detail`, a log or a visitor, FMP's plan message included. |
| One source per view | A view uses one source; a source module imports no other source's module (ADR-005, `source-boundary.test.ts`). |
| Cache | In memory, per server instance, per model lifetime, keyed by ticker; failures are remembered for a minute. |
| Retries | None. The failure cache keeps a failure for a minute, and a retry against a rate limit makes it worse. |
| Logging | Every call and cache lookup is a structured event with no ticker, key or URL (`docs/logging.md`). |

## The sources

| Source | Module | Fetches | Access |
|---|---|---|---|
| FMP | `fmp.ts`, `fmp-info.ts` | Annual and TTM statements, ratios, estimates, earnings, profile, news, prices, price target, peers. | `https://financialmodelingprep.com/stable`, key in the query (`apikey`). |
| Yahoo | `yahoo.ts`, `yahoo-parse.ts` | Statements (annual and trailing series), profile, news (a text search by company name), prices. | `yahoo-finance2` through the injectable `YahooClient`, loaded on first use. No key. |
| Eulerpool | `eulerpool.ts`, `eulerpool-parse.ts` | Annual statements, profile (the overview), one year of daily prices, fair value, AAQS quality score, supply chain. | `https://api.eulerpool.com/api/1`, key in an `Authorization: Bearer` header. |
| NYU | `nyu.ts` | One Damodaran `.xlsx` workbook per family and region. | `workbookUrl` from the catalog. No key. |

- `PROVIDERS` in `src/lib/source.ts` (browser-safe) declares which models each source serves. `MODELS` are statement,
  profile, prices, news, ratios, estimates, priceTarget, earnings, peers, supplyChain, fairValue and quality. The
  bindings in `providers/` must implement exactly the declared models (a type check), and `providers/registry.ts`
  wraps each fetcher in the model's shape check, the cache and `sourceCall`. The tabs that use the sources are in
  `docs/financials.md`.
- Parsing is pure and lives beside the I/O: `parseStatement` in `fmp.ts`, `fmp-info.ts` for the rest, `yahoo-parse.ts`,
  `eulerpool-parse.ts`. They read `unknown` with `isRecord`, `field`, `str` and `num` from `coerce.ts`, and may throw a
  `SourceError` for a response they cannot use.
- FMP's statements keep numeric fields as lines in first-seen order, newest year first, at most five years. TTM uses
  the `-ttm` endpoint with `limit=1` and keeps the newest row.
- Eulerpool's statements are fetched together with the company's currency (`equity/overview`); if the currency lookup
  fails the figures still show, without a currency. The fair value does the same.
- Yahoo's news looks up the company name first and falls back to the ticker; a statement looks up the reporting
  currency and goes on without it. A trailing balance sheet is the latest annual one.
- Eulerpool's fair value and quality score are loaded by `insight.ts` for the valuation page (see
  [valuation](valuation.md)); each part may fail without hiding the other.
- `src/lib/yahoo.ts` maps a Capital IQ ticker (`ENXTAM:ABN`) to a Yahoo symbol or quote link for the Multiples pages;
  it does no fetching.

## The HTTP layer (`http.ts`)

- `fetchE` is `fetch` with `AbortSignal.timeout(FETCH_TIMEOUT_MS)` (10 s). A connection failure or the timeout is
  `<label> could not be reached`, with the error's class name as `detail`.
- `readBodyE` and `readBytesE` read at most `MAX_BYTES` (5 MiB). A declared `content-length` over the cap is refused
  before reading, and a stream is cancelled the moment it passes the cap, whatever it declared. Too large is
  `<label> response too large`; a failed read is `<label> response could not be read`.
- `statusFailure` sorts a status: 2xx is no failure, 401 `config` ("rejected the API key"), 402 and 403 `plan`, 429
  `limit`, anything else `unavailable` (`<label> returned <status>`).
- `attempt` runs a synchronous step such as a parser inside `Effect.try`. A `SourceError` it throws is kept
  (`Unexpected`); anything else is `<label> is unavailable` with only the class name, because a parser bug's text can
  carry a URL.
- `toSourceError` is the one place a failure becomes a `SourceError`. `runSource` runs a program at the promise edge;
  `runSourceOr` also turns `NotFound` into a given empty value, which the cache may keep.

## No upstream text

- `message` is fixed text naming the source, written in the source module or `http.ts`. `detail` is a class name or a
  status (`TypeError`, `Error 503`, `status 503`). Neither holds what the upstream sent.
- FMP: the key is removed from the body (bare and URL-encoded) before it is parsed. FMP's own `Error Message` is sorted
  first (invalid key is `config`, a limit message is `limit`), and anything else is a `plan` failure with the fixed
  message `Not available on this FMP plan`; FMP's text is used only to sort, never kept.
- Eulerpool: the key travels in a header, never in the URL; every message is fixed; a body that is not JSON is
  `Unexpected response from Eulerpool`.
- Yahoo: `classify` sorts a library error once, in the order not found, rate limit (`429` or "too many requests"),
  unavailable. `detail` is `describe`: the error's name and an HTTP status found in its message, never the message.
- Only Yahoo's own not-found wording (`NOT_FOUND`, thrown as a plain `Error`) becomes an empty result. An `HTTPError`
  never does, whatever its text says, because the cache keeps an empty result for a day.
- Visitors read `sourceFailureMessage(error, symbol, label, keyName)`: fixed text for each `SourceError` kind, which
  quotes no error's message; any other error gets "`<label>` is unavailable right now for `<symbol>`". `failureKind` and `failureDetail` give the
  log fields.
- In the NYU path, `compare.ts` shows a `SourceError`'s message, or `the NYU file could not be loaded` for any other
  error; a missing column keeps its own message because it names a column from our catalog.
- A test per source holds that no upstream text reaches `detail` (ADR-013): `fmp-effect.test.ts`,
  `eulerpool-effect.test.ts`, `yahoo-effect.test.ts`, `nyu-effect.test.ts`.

## Caching (`cache.ts`, `providers/registry.ts`)

- `createCache` holds values in a `Map` per instance. A value is reused until its lifetime ends; concurrent callers for
  one key share one load.
- A failed refresh serves the stale copy and keeps it for `RETRY_MS` (10 min) so later requests do not each pay the
  timeout. A failed first load is remembered for `FAILURE_MS` (1 min) and rethrown without calling the source.
- At most 500 entries (`MAX_ENTRIES`) per cache, and 500 remembered failures: expired ones go first, then the oldest.
- Lifetimes (`MODEL_TTL_MS`): statement, profile, ratios, estimates, price target, peers, supply chain, fair value and
  quality one day; prices one hour; earnings six hours; news 15 minutes. The NYU workbook cache in `compare.ts` is one
  day.
- The key (`cacheKeyOf`) is the ticker, and for a statement kind, ticker and period, so a failure of one is never
  stored as another's result. It is never logged.

## `sourceCall` and events (`source-call.ts`, `docs/logging.md`)

- `sourceCall(source, operation, ttl, keyOf, fn)` is a cached fetcher whose cache logs `cache_lookup` and whose misses
  run `observed`, which logs `source_call`.
- `source_call` carries `source`, `operation`, `outcome` (`ok` or the failure kind, `error` for anything that is not a
  `SourceError`), `duration_ms`, and `error_type` for `error`. A success is `info`, a failure `warn`.
- `cache_lookup` carries `source`, `operation` and `result`: `hit`, `miss`, `joined` or `failed_recently`.
  `cache_stale_served` is logged when a refresh failed and the cached copy was served.
- `source_failed` is logged by the view loaders (`financials.ts`, `valuation.ts`, `insight.ts`) when a part could not
  be shown; `nyu_load_failed` by `compare.ts`.
- Fetchers that tests inject bypass `sourceCall`, so tests see only the events of the code under test. NYU has no
  registry entry; `compare.ts` wraps its download in `observed('nyu', 'workbook', ...)` itself.
- No event carries a ticker, key, URL, upstream text or address. `events.ts` also redacts values under sensitive keys.

## `safeUrl` (`src/lib/safe-url.ts`)

- It returns the URL as an absolute string when it is `http:` or `https:` (surrounding spaces trimmed), and `null` for
  anything else: other schemes, relative paths, junk, empty and non-string values.
- Every link that comes from API data passes it in the parsers: a profile's `website` (FMP, Yahoo, Eulerpool) and a news
  item's link (FMP `url`, Yahoo `link`). A news item with an unsafe URL stays, with `url: null`.

## The source boundary

- A source module imports the shared shapes (`source-data.ts`), `coerce.ts`, `http.ts` and `source-error.ts`, never
  another source's module. `source-boundary.test.ts` checks it for each pair of FMP, Yahoo, Eulerpool and NYU, and that a
  file which also runs in the browser imports its types from `source-data.ts` and not from a server module.
- A view uses one source. `src/lib/source.ts` decides it per ticker (a dot suffix means Yahoo; Eulerpool only when
  asked for) and whether a period exists for it.
- Eulerpool's fair value and quality score are the one use of a second source in a page, and they never enter the
  calculation (see [valuation](valuation.md)).
- `nyu.ts` is not in that test; it imports only `http.ts`, the catalog and SheetJS.

## The Effect boundary

- Effect may be imported only in `eulerpool.ts`, `fmp.ts`, `http.ts`, `nyu.ts`, `yahoo-parse.ts` and `yahoo.ts`
  (`ALLOWED` in `effect-boundary.test.ts`, which scans `src/` and `scripts/` and fails on any other file).
  `fmp-info.ts` and `eulerpool-parse.ts` may use it but do not.
- Rules for those modules (ADR-013 decision 4, extended to NYU by ADR-016):
  - everything that can throw (a library call, `JSON.parse`, a parser) goes through `Effect.try`, `Effect.tryPromise` or
    `attempt`;
  - import by subpath (`effect/Effect`, `effect/Data`), never the `effect` index; the package is pinned exactly and
    written against the installed v4 types;
  - exported functions keep their promise signatures and their injectable `fetchFn` or `client`; the tests of each
    module are its contract;
  - not used: retries, layers, Effect's logger, `Config`, `Redacted`, its `Cache`, and `@effect/vitest`.
- `yahoo.ts` bounds each library call with `Effect.timeoutOrElse` at `FETCH_TIMEOUT_MS`; a timeout is `Unavailable`
  with detail `TimeoutError`, and the late answer, a failure included, is dropped.
- The failures are `Data.TaggedError` classes, so a failure kind that a function does not handle, or a raw error passed
  on, does not compile (ADR-013). What no type catches is upstream text in `detail`, and
  an error thrown outside `Effect.try`; the per-source tests cover both.

## The NYU workbook download (`nyu.ts`)

Only the fetch and its failures; the workbook's contents and the comparison are in
[industry comparison](industry-comparison.md).

- `fetchWorkbook(family, regionId, fetchFn)` fetches `workbookUrl(family, regionId)` with `fetchE`. NYU needs no key, so
  any status that is not a success is `NYU returned <status>` with detail `status <status>`; the URL is never in the
  message.
- The body is read with `readBytesE` under the same 5 MiB cap (`MAX_WORKBOOK_BYTES`), then parsed by `parseWorkbook`
  inside `attempt`. A file that is not a workbook with the expected sheet is `NYU data is unavailable`; a parser or
  SheetJS bug is the same, with only the class name as `detail`.
- It rejects with a `SourceError`; `parseWorkbook` and `pickColumn` stay plain functions that throw.
- `compare.ts` caches a workbook for a day, logs the download as `source_call` and each failure as `nyu_load_failed`
  (`outcome` and `detail` for a `SourceError`, `error_type` for anything else), and shows `Data unavailable: <message>`
  on the page.

## Testing

- Each module has its tests with an injected `fetchFn` or `YahooClient`; no test touches the network.
- `effect-boundary.test.ts` and `source-boundary.test.ts` are the two boundary tests. `providers.test.ts` is the
  registration test.
- `pnpm run check:data` fetches the real NYU files; it is outside the unit tests.
- `pnpm run check:sources` (`providers/providers.live.ts`) calls the real FMP, Yahoo and Eulerpool with each model's fetcher
  and sorts each result with `checkModel` (`providers/contract.ts`); `check-sources.yml` runs it every Monday at 06:00 UTC.
  A source whose key is not set is skipped. `RECORD_FIXTURES=1 pnpm run check:sources` also writes
  `providers/fixtures/<provider>/<model>.json` for each model that came back `ok`: its structure with the data removed
  (every number 1, every text `x`, a list cut to two items), because the repository is public and the data is the
  providers'. `fixtures.test.ts` runs each through the model's check.

## Out of scope

- The tab loaders, page state and the views that use the sources (`docs/financials.md`).
- The NYU workbook parsing and the Multiples comparison ([industry comparison](industry-comparison.md)).
- Valuation maths and Eulerpool's role in it ([valuation](valuation.md)).
- Sign in and who may reach `/financials` ([login](login.md) and [page access](page-access.md)).
- Retries, a shared cache across instances, and a log destination (#223).

## Behaviour

Each statement cites the Vitest tests that prove it (jan-ru/control-tower ADR-0016), as `file::describe::test`.

- Every source failure is one of the shared failures and reaches callers as a `SourceError` of the matching kind, with a
  parser's own `SourceError` kept as it is and its detail kept.
  `src/lib/server/http-effect.test.ts::toSourceError::keeps the detail and the parser’s own error`
- An HTTP status is sorted the same way for FMP and Eulerpool (`statusFailure`): success is no failure, 401 is
  `config`, 402 and 403 are `plan`, 429 is `limit`, anything else is `unavailable`.
  `src/lib/server/http.test.ts::statusError::sorts a status the same way for every source that uses it`
  `src/lib/server/fmp.test.ts::fetchStatement::maps HTTP statuses to error kinds`
- A request carries the shared timeout, a failure to connect says the source could not be reached without the error's
  text, and a body is capped: a declared length over the cap is refused before reading, a stream that grows past it is
  refused, and a failed read gives a fixed message.
  `src/lib/server/http.test.ts::fetchWithTimeout::passes the request on with the shared timeout`
  `src/lib/server/http.test.ts::fetchWithTimeout::says the source could not be reached, without the error text`
  `src/lib/server/http.test.ts::readBody::refuses a body whose declared length is over the cap, before reading it`
  `src/lib/server/http.test.ts::readBody::refuses a body that grows past the cap without declaring it`
  `src/lib/server/http.test.ts::readBody::says the body could not be read when the stream fails, without the error text`
  `src/lib/server/http.test.ts::readBytes (#240)::refuses a body over the cap, declared or not`
- A parser step keeps a `SourceError` it throws and turns any other throw into "unavailable" with only the class name,
  in `http.ts` and in FMP and Eulerpool.
  `src/lib/server/http-effect.test.ts::attempt::keeps a SourceError a step threw, and hides the text of anything else`
- `detail` holds a class name and never the upstream's text, for a failed connection or a body that breaks off.
  `src/lib/server/fmp-effect.test.ts::the log detail::names the class of a failed connection, never its text`
  `src/lib/server/fmp-effect.test.ts::the log detail::names the class of a body that fails mid-read, never its text`
  `src/lib/server/eulerpool-effect.test.ts::the log detail::names the class of a failed connection, never its text`
  `src/lib/server/yahoo.test.ts::errors that look like not-found::carry the library error name and HTTP status for the log, never its text`
- The FMP key is removed from anything FMP echoes, bare or encoded, and from every error message.
  `src/lib/server/fmp.test.ts::fetchStatement::never leaks the key in an error message`
  `src/lib/server/fmp.test.ts::fetchStatement::keeps a bare key echoed in a plan error message out of the error`
  `src/lib/server/fmp-effect.test.ts::the log detail::keeps the key out of a plan message that echoes it`
- FMP's own `Error Message` wins over the status, and the status is used when the body is not FMP's error; a success
  that is not JSON is an unexpected response.
  `src/lib/server/fmp-effect.test.ts::a failed status::takes FMP’s own message over the status`
  `src/lib/server/fmp-effect.test.ts::a failed status::falls back to the status when the body is not FMP’s error`
  `src/lib/server/fmp-effect.test.ts::a failed status::reads a success that is not JSON as an unexpected response`
  `src/lib/server/fmp.test.ts::parseStatement::maps FMP error bodies to SourceError kinds`
- FMP statements are newest first and five at most, and a TTM request uses the `-ttm` endpoint with one row.
  `src/lib/server/fmp.test.ts::parseStatement::orders years newest first and keeps at most five`
  `src/lib/server/fmp.test.ts::fetchStatement::uses the -ttm endpoint with limit 1 and no period for TTM`
- Eulerpool sends its key as a bearer token and never in the URL, and sorts a failed status into a fixed message.
  `src/lib/server/eulerpool.test.ts::eulerpoolGet::sends the key as a bearer token and never puts it in the URL`
- A security Eulerpool does not know (404) is the empty value of each fetcher, a rejected key is passed on and not
  turned into an empty table, and a failed currency lookup drops only the currency of a statement.
  `src/lib/server/eulerpool-effect.test.ts::the currency lookup::drops only the currency when it fails, and the statement still comes`
  `src/lib/server/eulerpool-effect.test.ts::the currency lookup::does not hide a failed statement`
  `src/lib/server/eulerpool.test.ts::fetchEulerpoolStatement::passes a rejected key on, not an empty table`
- Yahoo turns only its own not-found wording into an empty result, and never an error that merely looks like it or that
  is a rate limit, since the cache keeps an empty result for a day.
  `src/lib/server/yahoo.test.ts::errors::turns not-found answers into empty results`
  `src/lib/server/yahoo.test.ts::errors that look like not-found::are empty results only for Yahoo's own wording, which the library throws as a plain Error`
  `src/lib/server/yahoo.test.ts::errors that look like not-found::are not turned into an empty (cached) result when the text is a rate limit`
- Yahoo sorts a failure once, in the order not found, rate limit, unavailable, with fixed messages.
  `src/lib/server/yahoo-effect.test.ts::each kind of failure::sorts a failure once, in the order not found, rate limit, unavailable`
  `src/lib/server/yahoo.test.ts::errors::maps rate limits and everything else to SourceError kinds`
- A Yahoo call stops after `FETCH_TIMEOUT_MS` and is "unavailable"; a slow name or currency lookup costs only that part;
  the library is loaded once on first use, a failed import is retried by the next call, and a library that cannot load
  is "unavailable" without its text.
  `src/lib/server/yahoo.test.ts::defaultClient::wraps the library, builds it once, and forgets a failed import so the next call retries`
  `src/lib/server/yahoo-effect.test.ts::each kind of failure::makes a library that cannot load unavailable, without its text`
  `src/lib/server/yahoo-effect.test.ts::a Yahoo call that does not answer::is only the name lookup for news: the search still runs, for the ticker`
  `src/lib/server/yahoo-effect.test.ts::a Yahoo call that does not answer::is only the currency lookup for a statement: the statement comes without a currency`
- `safeUrl` accepts only absolute `http` and `https` URLs, and the parsers drop an unsafe website or link.
  `src/lib/safe-url.test.ts::safeUrl::accepts http and https`
  `src/lib/safe-url.test.ts::safeUrl::rejects other schemes`
  `src/lib/safe-url.test.ts::safeUrl::rejects relative, malformed, empty and non-string values`
  `src/lib/server/fmp-info.test.ts::parseProfile::drops an unsafe website`
  `src/lib/server/fmp-info.test.ts::parseNews::drops items without a title and unsafe urls, and truncates long text`
  `src/lib/server/yahoo-parse.test.ts::parseYahooProfile::drops an unsafe website`
- A cache reuses a value until it expires, shares one load between concurrent callers, serves the stale value when a
  refresh fails and backs off, remembers a failed first load briefly, and stays within its entry limit, dropping expired
  entries first and then the oldest.
  `src/lib/server/cache.test.ts::createCache::reuses a value until it expires`
  `src/lib/server/cache.test.ts::createCache::shares one load between concurrent callers`
  `src/lib/server/cache.test.ts::createCache::serves the stale value when a refresh fails`
  `src/lib/server/cache.test.ts::createCache::backs off for RETRY_MS after a failed refresh`
  `src/lib/server/cache.test.ts::createCache::rejects when there is nothing to fall back on, then retries after the failure expires`
  `src/lib/server/cache.test.ts::createCache size limit::drops expired entries first, then the oldest, to stay within maxEntries`
- A statement is cached per kind, ticker and period, anything else per ticker, and the key is never logged; every model
  has a provider, a lifetime and an event name.
  `src/lib/server/providers/providers.test.ts::cacheKeyOf::keys a statement by kind, ticker and period, and anything else by ticker, never by the key`
  `src/lib/server/providers/providers.test.ts::registration: what each provider declares is what it implements::every model has a provider, a cache lifetime and an event name in snake_case`
  `src/lib/server/financials-yahoo-cache.test.ts::Yahoo caches::keeps prices for 1 h, news for 15 min and the profile for 24 h, per symbol`
- A result out of its model's shape becomes a `SourceError` without the upstream text.
  `src/lib/server/providers/providers.test.ts::shapeChecked::turns a result out of shape into a SourceError without the upstream text`
  `src/lib/server/providers/providers.test.ts::MODEL_CHECKS::refuses what drifted: a string for a number, a missing list, a raw response`
- `observed` logs `source_call` with the outcome and duration (a failure at `warn`, anything that is not a `SourceError`
  as `error` without its text), and `sourceCall` logs the cache lookup too, never the ticker or the key.
  `src/lib/server/source-call.test.ts::observed::logs an ok call with its duration and passes the value through`
  `src/lib/server/source-call.test.ts::observed::logs a failure with its kind, at warn, and rethrows it`
  `src/lib/server/source-call.test.ts::observed::calls anything that is not a SourceError error, and never logs its text`
  `src/lib/server/source-call.test.ts::sourceCall::logs a miss and the call, then a hit, and never the ticker or the key`
  `src/lib/server/source-call.test.ts::sourceCall::remembers a failure, and says so on the next lookup without calling the source again`
  `src/lib/server/cache.test.ts::cache events::names a labelled cache in its lookups and its stale copies, never by the key`
- A visitor reads fixed text for a `SourceError`'s kind and no error's own text, and the log gets its kind and detail.
  `src/lib/server/source-error.test.ts::sourceFailureMessage::never shows the text of an error that is not a SourceError`
  `src/lib/server/source-error.test.ts::sourceFailureMessage::names the key of the source that rejected it`
  `src/lib/server/source-error.test.ts::failureKind::is a SourceError's kind and 'error' for anything else`
- Eulerpool's fair value and quality score each fail on their own, say why without the key or a URL, and are cached for
  a day.
  `src/lib/server/insight.test.ts::loadInsight::keeps the part that worked when the other fails, and says why without the key or a URL`
  `src/lib/server/insight.test.ts::loadInsight::never shows the text of an unexpected error`
  `src/lib/server/insight.test.ts::insightFetchers::are cached for a day`
- A source module imports no other source's module, and a file that also runs in the browser takes its types from
  `source-data`.
  `src/lib/server/source-boundary.test.ts::source boundaries::no source module imports another source's module`
  `src/lib/server/source-boundary.test.ts::source boundaries::a file that also runs in the browser imports its types from source-data and not from a server module`
- Effect is imported only in the listed source modules, and every listed module does import it.
  `src/lib/server/effect-boundary.test.ts::the Effect boundary::finds Effect in each allowed file, so the scan reads what it should`
  `src/lib/server/effect-boundary.test.ts::the Effect boundary::finds it in no other file under src/ or scripts/`
- The NYU download rejects with a `SourceError` that names the status and never the URL, refuses a file over the size
  cap, declared or not, and turns a failed fetch, a file that is not a workbook and a parser bug into "unavailable" with
  only a class name.
  `src/lib/server/nyu.test.ts::fetchWorkbook::says NYU could not be reached, with the class name only, when the fetch fails`
  `src/lib/server/nyu.test.ts::fetchWorkbook::says the data is unavailable when the file is not a workbook with the expected sheet`
  `src/lib/server/nyu-effect.test.ts::fetchWorkbook on Effect::turns a parser bug that carries a URL into "unavailable", with the class name only (M9)`
  `src/lib/server/nyu.test.ts::fetchWorkbook::rejects with a SourceError that names the status and never the URL (#240)`
  `src/lib/server/nyu.test.ts::fetchWorkbook::rejects a file whose declared size is over the limit`
  `src/lib/server/nyu.test.ts::fetchWorkbook::rejects a body over the limit even without a content-length header`
- A failed workbook is reported on the page without losing the others, and the page shows only a `SourceError`'s
  message, never another error's text.
  `src/lib/server/compare.test.ts::getComparison::reports a failed workbook without losing the others`
  `src/lib/server/compare.test.ts::getComparison::never shows the text of an error that is not a SourceError, which can carry a URL (#240)`
- A workbook download is logged as `source_call` and a repeat lookup as a hit, and a failed download logs its status and
  no URL.
  `src/lib/server/compare-load.test.ts::loadWorkbook events::logs the download of a workbook as a source_call, and a second lookup as a hit`
  `src/lib/server/compare-load.test.ts::loadWorkbook events::logs a real download failure with its status as detail, and no URL (#240)`
- A Capital IQ ticker maps to a Yahoo symbol or quote link, and to none for an unmapped exchange.
  `src/lib/yahoo.test.ts::yahooQuote::adds the Yahoo suffix for the exchange`
  `src/lib/yahoo.test.ts::yahooQuote::has no quote page for unmapped exchanges, odd symbols or missing tickers`
- FMP's plan message never reaches a visitor: a `plan` failure carries fixed text, and the visitor's message quotes
  none.
  `src/lib/server/fmp-effect.test.ts::a failed status::shows a fixed plan message, never FMP’s own text (#264)`
  `src/lib/server/source-error.test.ts::sourceFailureMessage::never shows the message of a plan failure (#264)`
- Caches are in memory per server instance, so each instance fetches again.
  `src/lib/server/cache.test.ts::cached::keeps its entries in the memory of one instance, so a fresh module load fetches again`
- A scheduled contract check sorts each live result as `ok`, `drift` (a shape the model's check refuses, an empty
  statement or price list, a parser's "Unexpected response", or any error that is not a `SourceError`), `credentials`
  (a rejected key) or `unavailable` (a rate limit, a plan without the model, a timeout or a 5xx). `drift` and
  `credentials` fail the run; `unavailable` is listed in the job summary and does not.
  `src/lib/server/providers/contract.test.ts::outcomeOfValue::calls a value in another shape drift`
  `src/lib/server/providers/contract.test.ts::outcomeOfValue::calls an empty statement or price list drift, since a well-known company has rows`
  `src/lib/server/providers/contract.test.ts::outcomeOfError::sorts each kind of SourceError`
  `src/lib/server/providers/contract.test.ts::outcomeOfError::calls a parser's own unexpected-response error drift`
  `src/lib/server/providers/contract.test.ts::outcomeOfError::calls anything that is not a SourceError drift`
  `src/lib/server/providers/contract.test.ts::checkModel::returns the outcome of a value or of a thrown error and never throws`
- The check writes only the source, the model and the outcome (to the job summary and the test names): never a key, a
  URL, upstream text or a response.
  `src/lib/server/providers/providers.live.ts::live source contracts::every configured source returns every model in its shape`
- A recorded fixture has the structure of its model and none of the provider's data, and every model a provider serves
  has one (Eulerpool's are still to record).
  `src/lib/server/providers/fixture.test.ts::scrub::keeps the structure and removes the data`
  `src/lib/server/providers/fixture.test.ts::scrub::keeps the field names of a statement: its lines, and the keys of its values`
  `src/lib/server/providers/fixtures.test.ts::the recorded fixtures::every recorded model has a fixture in its shape that holds no data`
  `src/lib/server/providers/fixtures.test.ts::the recorded fixtures::no fixture is left over for a model its provider no longer serves`
