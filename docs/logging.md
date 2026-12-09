# Logging

Every log line is one structured event: a JSON object written by `logEvent` in `src/lib/server/events.ts`. The conventions are finance-tools' ([`LOGGING.md`](https://github.com/jan-ru/finance-tools/blob/main/LOGGING.md)), so both repositories log the same way. The reason, and where the events will go, is #223.

```ts
logEvent('warn', 'source_call', { source: 'fmp', operation: 'ratios', outcome: 'limit', duration_ms: 812 });
```

```json
{"request_id":"fra1::iad1::…","route":"/financials","source":"fmp","operation":"ratios","outcome":"limit","duration_ms":812,"time":"2026-12-04T10:00:00.000Z","level":"warn","event":"source_call"}
```

## The rules

- **An event is a stable, flat `snake_case` name** from `EVENTS` in `events.ts`, which says what each records. No dots, not the module name. `logEvent` only takes a name from `EVENTS`, so a new event is added there first.
- **Detail goes in fields**, flat values only (string, number, boolean, null). The outcomes of one operation share one event and an `outcome` field (`login` with `outcome: 'allowed' | 'refused' | 'failed'`), rather than one name per outcome.
- **Nothing else writes to the console.** `events.test.ts` fails on a `console.` anywhere in `src` outside `events.ts`.
- **Set up once, by the application.** `hooks.server.ts` configures the sink: every line carries the request's `request_id` (Vercel's `x-vercel-id` when well-formed, so our lines match Vercel's request log, else a new id) and its `route` (the route id, never the URL). Modules only call `logEvent`.
- **Logging never throws.** A sink that fails leaves a `log_call_failed` line instead, written straight to `console.error` with only the failed event's name: it is not in `EVENTS` and has no `time` or request fields.

## Privacy

By leaving things out: **no ticker, key, URL, upstream text or person.** A source failure carries the source, the part, the failure kind (`SourceErrorKind`, or `error`) and `SourceError.detail` (a class name and HTTP status). Any other error carries only its class name (`errorType`), and an unexpected error its stack frames without the message line (`stackFrames`). A person appears only as `user_hash`, the keyed hash of ADR-014.

The safety net: a value under a sensitive key is written as `***REDACTED***`, whatever a call site passes. The keys are finance-tools' list plus what is private here (`SENSITIVE_KEYS`: `key`, `token`, `secret`, `symbol`, `ticker`, `url`, `email`, `cookie`, ...), matched as the term itself or with a `_` before or after it (`api_key`, `cache_key`). Strings are cut at 1,000 characters.

## The events

| Event | When | Fields |
| --- | --- | --- |
| `source_call` | A call reached FMP, Yahoo, Eulerpool or NYU (a workbook download) | `source`, `operation`, `outcome` (`ok` or the failure kind), `duration_ms`; `error_type` when the outcome is `error` |
| `cache_lookup` | A lookup in a source cache, or the NYU workbook cache | `source`, `operation`, `result` (`hit`, `miss`, `joined`, `failed_recently`) |
| `cache_stale_served` | A refresh failed and the cached copy was served | `source`, `operation`, `outcome` |
| `source_failed` | A part of a view could not be shown, and the visitor got a message | `source`, `part`, `outcome`, `detail` |
| `nyu_load_failed` | The NYU (Damodaran) data could not be loaded | `part`, `outcome` (the failure kind, or `error`), `detail` (a status or class name) for a source failure, `error_type` otherwise; for a workbook also `family`, `region` |
| `login` | A sign-in finished | `outcome`, `reason` or `user_hash` |
| `client_opened` | A client PDF or KvK extract was opened on the Client page | `saved` (whether it held readable valuation data) |
| `unexpected_error` | An error SvelteKit did not expect | `error_id` (the reference the visitor sees), `method`, `error_type`, `stack` |

A source fetcher gets its cache and both of its events from `sourceCall(source, operation, ttl, keyOf, fetch)` in `source-call.ts`. Fetchers that tests inject bypass it, so tests see only the events of the code under test. The NYU workbook cache (`compare.ts`) wraps its download in `observed('nyu', 'workbook', ...)` the same way.

## Not yet

- **A destination.** The lines go to the host's log (Vercel's runtime log today, a short window on Hobby). Where they are kept and summed is still #223. Meanwhile production is watched from outside by the probe ([observability.md](observability.md), ADR-018).
- **OpenTelemetry.** As in finance-tools, nothing is exported. When a destination needs it, the fields map onto OTel's names (`duration_ms` onto `http.client.request.duration`, `outcome` onto `error.type`).
