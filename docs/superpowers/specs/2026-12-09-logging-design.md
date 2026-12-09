# Structured log events: `src/lib/server/events.ts`

- **Date:** 2026-12-09
- **Status:** written after the fact; describes the code as it is at release 2026.12.09
- **Issues:** #223 (observability; still open, see Out of scope), #227 (events, step 1), #228 (NYU workbook downloads as
  `source_call`), #240 (`detail` on source failures), #257 (the probe)
- **Decision record:** none for the events themselves. ADR-014 gives `user_hash` its key, and ADR-018 explains why the
  probe came before a log destination. Conventions are those of finance-tools' `LOGGING.md`.

## Goal

Write every log line as one structured JSON event that says what happened and never says who or what was asked. A
failure to log must not change the answer of the code that logs.

## Decisions

| Question | Decision |
|---|---|
| Form of a log line | One JSON object per line, written by `logEvent(level, event, fields)` in `src/lib/server/events.ts`. |
| What an event is | A name from `EVENTS`: flat `snake_case`, no dots, not a module name. `logEvent` takes only an `EventName`. |
| Where detail goes | In flat fields (string, number, boolean, null). The outcomes of one operation share one event and an `outcome` field. |
| How privacy is kept | By leaving things out at the call site, with a net underneath: sensitive field names are blanked and long strings are cut. |
| Who may write to the console | Only `events.ts`. A test fails on `console.` anywhere else in `src`. |
| Who sets up the sink | The application, once, in `hooks.server.ts`. Modules only call `logEvent`. |
| What if logging fails | Nothing is thrown. A line with `log_call_failed` is written to the console instead. |
| Where lines go | The host's log (Vercel's runtime log). Nothing is exported. |

## The line

`eventRecord` builds the record: the sink's context, then the call's fields (both through `redact`), then `time` (ISO),
`level` (`info`, `warn` or `error`) and `event`. The last three come last, so no field can overwrite them. An event name
that is not `snake_case` (`EVENT_NAME`) is written as `invalid_event_name`. The type `Fields` allows `undefined`, which
is left out of the line.

`hooks.server.ts` calls `configureEvents` once. Its `context` adds `request_id` and `route` to every line:

- `request_id` is Vercel's `x-vercel-id` when it matches `REQUEST_ID` (1 to 128 characters from `A-Za-z0-9._:-`), so our
  lines match Vercel's request log. Otherwise `requestIdOf` makes a new UUID. `handle` stores it in `locals.requestId`.
- `route` is `route.id`, never the URL, which can hold a ticker.
- Outside a request `getRequestEvent` throws. `contextOf` catches that, and the line has no context.

`resetEvents` puts back the default sink (the console, no context). Tests use it.

## The events (`EVENTS`)

| Event | Written by | Fields |
|---|---|---|
| `source_call` | `observed` in `source-call.ts` | `source`, `operation`, `outcome` (`ok` or the failure kind), `duration_ms`, and `error_type` when the outcome is `error`. `info` for `ok`, `warn` for a failure. |
| `cache_lookup` | `createCache` in `cache.ts`, for a labelled cache | `source`, `operation`, `result` (`hit`, `miss`, `joined`, `failed_recently`). |
| `cache_stale_served` | `createCache` | `source`, `operation`, `outcome` (the failure kind). `warn`. |
| `source_failed` | `financials.ts`, `valuation.ts`, `insight.ts` | `source`, `part`, `outcome`, `detail`. A part of a view could not be shown. `error`. |
| `nyu_load_failed` | `compare.ts`, `valuation.ts`, the page loaders of `/`, Valuation and Client | `part`, then `failureFields(error)`; a workbook also has `family`, `region`. `error`. |
| `login` | `/login/google/callback` | `outcome` (`allowed`, `refused`, `failed`), `reason` or `user_hash`. `info` when allowed, `warn` otherwise. |
| `client_opened` | Client page action | `saved`: whether the file held readable valuation data. Never a name, number or file name. |
| `unexpected_error` | `handleError` in `hooks.server.ts` | `error_id`, `method`, `error_type`, `stack`. `error`. |

Each name in `EVENTS` carries a one-line description of what it records.

## What is never logged

No ticker, key, URL, upstream text or person. The call sites leave them out:

- A source failure carries the source, the part, the failure kind (`SourceErrorKind`, or `error`) and
  `SourceError.detail`, which is a class name or an HTTP status.
- `errorType(error)` is the class name of a thrown value (`'null'` or `typeof` for a value that is not an `Error`). It is
  the only part of an unknown error that is logged.
- `failureFields(error)` gives `outcome` (the failure kind), `detail` (a `SourceError`'s detail) and `error_type` (only
  when the error is not a `SourceError`).
- `stackFrames(error)` keeps a stack without its first line, which holds the message, joined with ` | `. It is used for
  `unexpected_error` only. The visitor gets "Something went wrong." and the `error_id`, never the error text.
- A person is `user_hash` (`userHash` in `session.ts`): 8 hex characters of a keyed HMAC of the lower-cased address,
  keyed by `SESSION_SECRET` (ADR-014). The address is never logged.

The net under this is `redact`. A value whose key is sensitive is written as `***REDACTED***`, whatever a call site
passes. `SENSITIVE_KEYS` is `password`, `secret`, `token`, `key`, `apikey`, `authorization`, `auth`, `bearer`, `cookie`,
`email`, `url`, `symbol`, `ticker`. `isSensitive` matches a key case-insensitively when it is the term, or has the term
after `_` at its start or before `_` at its end (`api_key`, `cache_key`, `key_hash`, `url_x`). `keyboard`, `monkey`,
`urls_seen` and `user_hash` are not sensitive. The context is redacted too. A string longer than `MAX_VALUE_LENGTH`
(1000) is cut and ends with `…`.

## No other console

`events.ts` is the only file that calls `console.*`: the default sink writes `console[level](line)`, and the
`log_call_failed` fallback calls `console.error`. The describe `the sink is the only writer` in `events.test.ts` reads
every `.ts` and `.svelte` file under `src` except tests and `events.ts`, and fails when one matches `\bconsole\.`.
Tests of other modules spy on `console` or call `configureEvents` with their own `write` to read the lines.

## How `sourceCall` uses events

`sourceCall(source, operation, ttl, keyOf, fn)` in `source-call.ts` wraps a fetcher in `cached(...)` with the label
`{ source, operation }`, and runs `fn` through `observed`. A source fetcher thus gets both events from one call:

- A lookup in a labelled cache logs `cache_lookup` with `result` `hit`, `miss`, `joined` (a concurrent caller shares one
  load) or `failed_recently` (a failure is remembered for a short time and the source is not called again).
- Each call that reaches the source logs `source_call` with its duration (`Math.round` of the clock difference) and its
  outcome, and rethrows the error unchanged.
- When a refresh fails and an old value exists, the cache serves it and logs `cache_stale_served`.
- A cache with no label logs nothing, except the stale copy.
- The label has `source` and `operation` only. The cache key (which holds the ticker) is never a field.

`CallSource` is a `Source` or `'nyu'`, and `Operation` is a closed list of snake_case names. The NYU workbook cache
(`compare.ts`) wraps its download in `observed('nyu', 'workbook', ...)` and has its own `cache_lookup`. Fetchers that
tests inject bypass `sourceCall`, so tests see only the events of the code under test. How the sources and their caches
work is in [`2026-12-09-data-sources-design.md`](2026-12-09-data-sources-design.md).

## Testing

- `src/lib/server/events.test.ts`: names, redaction, the record, `failureFields`, `errorType`, `stackFrames`,
  `requestIdOf`, `logEvent` and the console ban.
- `src/lib/server/source-call.test.ts` and `cache.test.ts` (`cache events`): the events of a call and of the cache,
  with no ticker or key in the output.
- `src/lib/server/compare-load.test.ts`: the NYU workbook events.
- `src/hooks.server.test.ts`: the request id and `unexpected_error`.
- `src/routes/login/google/server.test.ts` and `src/lib/server/session.test.ts`: `login` and `userHash`.

## Out of scope

- **A destination.** Lines go to the host's log, which keeps a short window on Hobby. Where they are kept and summed is
  still #223. Meanwhile the probe watches production from outside (`docs/observability.md`, ADR-018).
- **OpenTelemetry.** Nothing is exported. `docs/logging.md` notes how the fields would map when a destination needs it.
- **Metrics, tracing and alerting on events.** Not built.
- The sources and their caches: [`2026-12-09-data-sources-design.md`](2026-12-09-data-sources-design.md).
- Sign-in and its session: [`2026-11-26-google-sign-in-design.md`](2026-11-26-google-sign-in-design.md).

## Behaviour

Each statement cites the Vitest tests that prove it (jan-ru/control-tower ADR-0016), as `file::describe::test`.

- Every event name in `EVENTS` is flat `snake_case`; dotted, prose, hyphenated and module-prefixed names do not match
  `EVENT_NAME`.
  `src/lib/server/events.test.ts::EVENTS::refuses dotted, prose and module-prefixed names`
- A key is sensitive when it is a listed term, or has the term after or before a `_`, in any case; unrelated keys such as
  `user_hash` are not.
  `src/lib/server/events.test.ts::isSensitive and redact::matches a term, or the term with a _ before or after it, in any case`
- A sensitive value is written as `***REDACTED***` whatever the call site passes, undefined fields are left out and long
  strings are cut.
  `src/lib/server/events.test.ts::isSensitive and redact::blanks sensitive values, leaves out undefined and cuts long strings`
- The record carries the context and the fields, and `time`, `level` and `event` come last, so no field overwrites them.
  `src/lib/server/events.test.ts::eventRecord::puts the context and fields in, and time, level and event last so no field can overwrite them`
- A name that is not `snake_case` is written as `invalid_event_name`.
  `src/lib/server/events.test.ts::eventRecord::replaces a name that is not snake_case`
- The context is redacted as well.
  `src/lib/server/events.test.ts::eventRecord::redacts the context as well`
- `logEvent` writes one JSON line at the given level, with the request's context, and redacts a field such as `symbol`.
  `src/lib/server/events.test.ts::logEvent::writes one JSON line at the level, with the context of the request`
- Outside a request, where the context throws, `logEvent` logs without context.
  `src/lib/server/events.test.ts::logEvent::logs without context outside a request, where the context throws`
- `logEvent` never throws: a failing sink leaves a `log_call_failed` line on the console.
  `src/lib/server/events.test.ts::logEvent::never throws: a sink that fails leaves a log_call_failed line on the console`
- The default sink writes to the console.
  `src/lib/server/events.test.ts::logEvent::writes to the console by default`
- `errorType` gives the class name of a thrown value and never its message.
  `src/lib/server/events.test.ts::errorType and stackFrames::gives the class name of an error, never its message`
- `stackFrames` keeps the frames of a stack and drops the first line, which holds the message.
  `src/lib/server/events.test.ts::errorType and stackFrames::keeps the frames of a stack and drops the first line with the message`
- `failureFields` gives a `SourceError`'s kind and detail, and anything else's class name, never a message.
  `src/lib/server/events.test.ts::failureFields (#240)::gives a SourceError’s kind and detail, and anything else’s class name, never a message`
- The request id is Vercel's `x-vercel-id` when it is well-formed, else a new one.
  `src/lib/server/events.test.ts::requestIdOf::takes Vercel's x-vercel-id when it is well-formed`
  `src/lib/server/events.test.ts::requestIdOf::makes a new one when it is missing, too long or holds odd characters`
  `src/hooks.server.test.ts::handle: the request id::takes Vercel's x-vercel-id, or makes one`
- No file under `src` but `events.ts` writes to the console.
  `src/lib/server/events.test.ts::the sink is the only writer::finds the source files`
  `src/lib/server/events.test.ts::the sink is the only writer::no file but events.ts writes to the console`
- An unexpected error is logged as `unexpected_error` with a reference, the request id and route, and its class name;
  the visitor gets the reference and a generic message, and the error text never reaches the line. Expected and
  framework errors are left alone.
  `src/hooks.server.test.ts::handleError::logs an unexpected error with a reference and hides its text`
  `src/hooks.server.test.ts::handleError::leaves expected and framework errors as they are`
- A person is logged only as `user_hash`: 8 hex characters of a keyed hash of the lower-cased address, which differs
  with the key.
  `src/lib/server/session.test.ts::userHash::is 8 hex characters, stable, case-insensitive, and keyed`
  `src/routes/login/google/server.test.ts::GET /login/google/callback::logs in an address on the list and returns to from`
- `observed` logs an `ok` call with its duration at `info` and passes the value through; a failure is logged with its
  kind at `warn` and rethrown; an error that is not a `SourceError` is `error` and its text is never logged.
  `src/lib/server/source-call.test.ts::observed::logs an ok call with its duration and passes the value through`
  `src/lib/server/source-call.test.ts::observed::logs a failure with its kind, at warn, and rethrows it`
  `src/lib/server/source-call.test.ts::observed::calls anything that is not a SourceError error, and never logs its text`
- `sourceCall` logs a miss, the call and then a hit, and the ticker and key never appear in the lines; a failure is
  remembered and the next lookup is `failed_recently` without a second call to the source.
  `src/lib/server/source-call.test.ts::sourceCall::logs a miss and the call, then a hit, and never the ticker or the key`
  `src/lib/server/source-call.test.ts::sourceCall::remembers a failure, and says so on the next lookup without calling the source again`
- A labelled cache logs `miss`, `joined` and `hit` lookups and `cache_stale_served` by source and operation, never by
  key; a cache without a label logs only a stale copy served; the label passes through `cached()`.
  `src/lib/server/cache.test.ts::cache events::names a labelled cache in its lookups and its stale copies, never by the key`
  `src/lib/server/cache.test.ts::cache events::logs nothing for a cache without a label but a stale copy served`
  `src/lib/server/cache.test.ts::cache events::passes a label through cached()`
- The NYU workbook download is logged as a `source_call` with a `cache_lookup`, and a failed download carries the class
  of the error, or its status as `detail`, and no URL.
  `src/lib/server/compare-load.test.ts::loadWorkbook events::logs the download of a workbook as a source_call, and a second lookup as a hit`
  `src/lib/server/compare-load.test.ts::loadWorkbook events::logs a failed download with the class of the error, never its text`
  `src/lib/server/compare-load.test.ts::loadWorkbook events::logs a real download failure with its status as detail, and no URL (#240)`
- A failed part of a view is logged as `source_failed` with the failure kind and no key or URL.
  `src/lib/server/insight.test.ts::loadInsight::keeps the part that worked when the other fails, and says why without the key or a URL`
  `src/lib/server/financials-eulerpool.test.ts::Eulerpool as the source::names Eulerpool and its key in failure messages, without the key`
- `client_opened` records only whether the file held saved data.
  `src/routes/financials/client/page.server.test.ts::Open::logs only whether the file held saved data`
