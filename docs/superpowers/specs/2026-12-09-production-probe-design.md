# Production probe: availability and response time, before a log destination

Date: 2026-12-09. Status: design approved.
Related: #223 (privacy-safe production observability), #175 (Cloudflare), `docs/logging.md`, `RELEASING.md`.

## Why

#223 asks what production is doing: whether it is up, how fast it answers, and whether trouble lasts. Today nothing watches it. The app's structured events (`docs/logging.md`) go only to Vercel's runtime log, which on the Hobby plan keeps a short window, and nothing alerts.

On Hobby, Vercel's log drains and Observability Plus need the Pro plan, so a log destination means the app sending its own events to an outside service with one more secret. That choice waits: either for a free destination worth the secret, or for the move to Cloudflare (#175), whose analytics come with the platform.

A probe answers the first questions now, with no app change, no secret and no outside account: a scheduled GitHub Actions workflow requests a few production pages and records what it saw.

## Decisions

| Question | Decision |
|---|---|
| Log destination | None for now. App events stay in Vercel's runtime log. |
| What watches production | A scheduled probe in GitHub Actions (`probe.yml`), once a day (07:00 UTC; every 30 minutes in the first design). |
| How it is built | A TypeScript script (`scripts/probe.ts`) over pure, tested logic in `src/lib/probe/`, as the overview PDF is built. |
| Settings | `probe.config.json` at the repository root; each part can be switched off. |
| Alert | The run fails, so GitHub emails the owner, only on trouble that lasts through every retry. |
| Results | One JSON artifact per run, kept 90 days. |
| Release summary | Flat numbers in `metrics.json` `extra` and one line on the overview PDF's quality page. |
| Decision record | ADR-018, theme `Delivery`. |

## Settings: `probe.config.json`

```json
{
  "enabled": true,
  "base_url": "https://my-svelte-app-alpha.vercel.app",
  "pages": ["/", "/industries", "/financials"],
  "timeout_ms": 10000,
  "slow_ms": 3000,
  "attempts": 3,
  "retry_delay_s": 60,
  "alert": true,
  "keep_results": true,
  "release_summary": true
}
```

- `enabled: false` turns the probe off: the scheduled run starts, reads the file, and stops with success.
- `alert`, `keep_results` and `release_summary` switch those parts independently.
- `parseProbeConfig(value: unknown)` in `src/lib/probe/config.ts` checks the shape and returns a `readonly` `ProbeConfig`, or names what is wrong. A test reads the real file through it, so a broken settings file fails CI rather than the scheduled run. Rules: `base_url` is `https:`; each page starts with `/` and carries no query; numbers are positive integers; `attempts` is 1 to 5; `slow_ms` is below `timeout_ms`.
- The schedule cannot live in this file: GitHub reads it from the workflow. It is one cron line in `probe.yml` (`0 7 * * *`), plus `workflow_dispatch` for a manual run.

## The probe

`scripts/probe.ts` is thin I/O; it imports `src/lib/probe/` relatively with `.ts`, as `scripts/build-overview.ts` does, so it runs with `node scripts/probe.ts` and needs no `pnpm install`.

For each page, one check:

- An anonymous `GET` of `base_url` + path, no cookies, `redirect: 'manual'`, aborted after `timeout_ms`.
- It records the status (or `timeout`, or `network` for a failed connection), the response time in milliseconds and the time. Nothing else: no headers, no body. No secret is involved, so nothing private can reach the results.
- `/` and `/industries` are usually served from Vercel's cache. `/financials` always runs the server function (the anonymous locked page is rendered for each request, `no-store`), so a failing function is noticed too.

Classification is pure (`classify(check, config)` in `src/lib/probe/check.ts`):

- **down**: a timeout, a network failure, or a status other than 200;
- **slow**: status 200, slower than `slow_ms`;
- **up**: otherwise.

## The alert rule

Trouble must last before it alerts:

- A page that is down or slow is checked again, up to `attempts` checks in all, `retry_delay_s` apart (by default 3 checks over about 2 minutes). A page that comes back up stops retrying.
- A page's **outcome** is its last check's class. A run's outcome is **incident** when any page ends down or slow.
- With `alert: true`, an incident makes the run fail, so GitHub emails the owner. With `alert: false`, the incident is recorded and the run passes.
- The decision is pure (`runOutcome(pages)` in `src/lib/probe/check.ts`); the script only sets the exit code.

GitHub's scheduler has two limits, written into the docs: scheduled runs can start late or be dropped when GitHub is busy, so this is a coarse check, not monitoring to the minute; and GitHub disables a schedule after 60 days without activity in the repository.

## Keeping results

With `keep_results: true`, each run uploads one artifact, `probe-<run id>-<attempt>`, kept 90 days (the repository's maximum):

```json
{
  "schema": 1,
  "started_at": "2026-12-09T10:00:00.000Z",
  "outcome": "ok",
  "pages": [
    { "path": "/", "outcome": "up", "status": 200, "ms": 182, "checks": 1 },
    { "path": "/financials", "outcome": "slow", "status": 200, "ms": 4120, "checks": 3 }
  ]
}
```

`status` is a number, `"timeout"` or `"network"`; `ms` and `status` are the last check's. The shape is built and parsed by `src/lib/probe/result.ts`, so the summary rejects a file it does not understand rather than miscounting it.

## Release summary

With `release_summary: true`, the `build` job of `release-assets.yml` sums the probe since the previous release:

- A step downloads the `probe-*` artifacts created between the previous release tag's commit time and the tag's, listing and downloading them through the GitHub API (`gh api`, with the job's `actions: read`). The I/O is `scripts/probe-summary.ts`; the sum is pure (`summarize(results)` in `src/lib/probe/summary.ts`).
- It adds to `metrics.json` `extra`, which control-tower's schema already accepts as flat repository-specific numbers (no ADR needed there):
  - `production_probe_runs`: runs summed, so gaps from dropped schedules show;
  - `production_uptime_pct`: the share of page outcomes that were not down, to one decimal;
  - `production_response_p50_ms` and `production_response_p95_ms`: over each page's last check, when its status was 200;
  - `production_incidents`: runs whose outcome was incident.
- The overview PDF's quality page gets one line: *Production since the last release: 99.8% up over 336 runs, median 190 ms, p95 640 ms, 1 incident.*
- Control-tower's rule holds: a field left out means not measured. With no runs, a download that fails, or `release_summary: false`, the fields and the line are left out (the line says *Production: not measured*), never filled with 0. A failure here is a warning, like Scorecard's; it never stops the release.
- `Metrics` in `src/lib/metrics.ts` gains `extra?: Readonly<Record<string, number | string | boolean>>`, and `MetricsInput` an optional probe summary.

## Docs

- **`docs/observability.md`** (new): what is checked, how often, and the settings; what an alert email means; the runbook (open the failed run to see which page and how; check Vercel's status page and the runtime log; check what was deployed last; roll back as `RELEASING.md` says); what is kept where and for how long (probe artifacts 90 days; Vercel's runtime log, a short window on Hobby); GitHub's scheduler limits.
- **ADR-018, "A production probe before a log destination"**: drains and Observability Plus need Pro; why a probe first; what it cannot see. Theme `Delivery` in `ADR_THEMES`.
- `docs/logging.md` *Not yet* points to the probe and #223; `docs/workflows.md` lists `probe.yml`; `docs/overview.md` §4 mentions it in one sentence.
- **#223** stays open, narrowed to "a destination for the app's own events" (per-source failure rates, latency, cache hits), to revisit with #175.

## Testing

- `src/lib/probe/*.test.ts`, no network: `parseProbeConfig` (the real file, and each rule broken once); `classify` at each boundary (200 at `slow_ms`, 200 above it, 3xx, 5xx, timeout, network); `runOutcome`; the result shape round-tripping; `summarize` (empty input, all up, mixed, p50 and p95 on small sets, an unreadable file skipped and counted).
- The retry loop takes the fetcher and the wait as arguments (`probePage(path, config, fetchPage, wait)`), so it is tested with fakes: up first time, recovered on the second check, down on every check.
- `metrics.test.ts` and `quality.test.ts`: `extra` and the PDF line present with a summary, absent without.
- `src/lib/probe/script.test.ts` runs `scripts/probe.ts` with a stand-in fetch and its own `probe.config.json`, reads `probe.yml`, and runs the release step of `release-assets.yml` with stand-in `jq`, `git` and `gh`.
- The coverage floor of `src/lib` applies; `pnpm run check`, `pnpm run lint` and `check:ts-only` as always.

## Not in this design

- A log destination, or sending the app's events anywhere (#223, later; #175).
- Probing pages behind the login: that needs a session for a test account, a secret in GitHub. The anonymous `/financials` check covers the server function.
- Status pages, uptime badges, or alert channels other than GitHub's email.
- A new field in control-tower's schema: `extra` is enough.

## Delivery

One PR: settings and pure logic with tests, the two scripts, `probe.yml`, the `release-assets.yml` step, `metrics.ts` and the quality page, the docs and ADR-018. The first release after it merges sums only the runs since the probe started; `production_probe_runs` shows how few, and that needs no special case.

## Behaviour

Each statement cites the Vitest tests that prove it (jan-ru/control-tower ADR-0016), as `file::describe::test`.

- `probe.config.json` is checked on every CI run, so a broken settings file fails CI rather than the scheduled run;
  valid settings come back unchanged.
  `src/lib/probe/config.test.ts::parseProbeConfig::accepts the repository's probe.config.json`
  `src/lib/probe/config.test.ts::parseProbeConfig::returns valid settings unchanged`
- The settings are refused when they are not an object, carry an unknown key, miss a key or give a boolean as text,
  when `base_url` is not an `https:` URL without a trailing slash, query or fragment, when `pages` is empty or has a
  path with a query, when a number is not a positive whole number, when `attempts` is above 5, and when `slow_ms` is
  not below `timeout_ms`.
  `src/lib/probe/config.test.ts::parseProbeConfig::refuses each broken setting with its own message`
- A broken settings file reports every problem at once, in a fixed order.
  `src/lib/probe/config.test.ts::parseProbeConfig::lists every problem at once`
- A page path starts with one `/` and has no query, fragment or space, so it cannot name another host.
  `src/lib/probe/config.test.ts::isPagePath::takes a path that starts with one / and has no query, fragment or space`
- A check is down on a timeout, a network failure or any status but 200 (a redirect counts as down), slow when a 200
  takes longer than `slow_ms` (exactly `slow_ms` is up), and up otherwise.
  `src/lib/probe/check.test.ts::classify::is down on a timeout, a network failure or any status but 200, slow over slow_ms, and up otherwise`
- A page that is up is checked once, with no wait.
  `src/lib/probe/check.test.ts::probePage::checks a page once when it is up`
- A page that is down or slow is checked again after `retry_delay_s`, and stops retrying as soon as it is up; the
  result is the last check's.
  `src/lib/probe/check.test.ts::probePage::stops retrying once the page is back`
- A page that stays down or slow ends in that class after `attempts` checks, with the last check's status and time.
  `src/lib/probe/check.test.ts::probePage::ends down after every attempt failed, with the last check`
  `src/lib/probe/check.test.ts::probePage::ends slow when the page stays slow`
- With `attempts` 1 a page is checked once and never waited for.
  `src/lib/probe/check.test.ts::probePage::checks once with attempts 1`
- A run is an incident when any page ended down or slow, and ok when every page ended up.
  `src/lib/probe/check.test.ts::runOutcome::is ok when every page ended up`
  `src/lib/probe/check.test.ts::runOutcome::is an incident when a page ended slow or down`
- A run's result records schema 1, the start time, the outcome and each page, and no more.
  `src/lib/probe/result.test.ts::probeResult::records the run and its outcome`
- A result file reads back as it was written, and anything this code did not write (another schema, a bad time,
  outcome, status, time or check count, no pages) is refused, so the summary never miscounts it.
  `src/lib/probe/result.test.ts::parseProbeResult::reads back what probeResult wrote, through JSON`
- The job summary is a heading line and a table of the pages with outcome, status, time and checks.
  `src/lib/probe/result.test.ts::resultMarkdown::is a heading line and a table of the pages`
- `scripts/probe.ts` makes an anonymous `GET` per page, with no cookies, `redirect: 'manual'` and an abort after
  `timeout_ms`, and records only status, time and the number of checks. A timeout is the status `timeout` and any other
  failure is `network`.
  `src/lib/probe/script.test.ts::scripts/probe.ts::makes an anonymous GET per page with redirect manual and an abort after timeout_ms, and records only status, time and checks`
- `scripts/probe.ts` exits 0 when the probe is off (`enabled: false`) or no incident lasted, 1 on an incident when
  `alert` is on (a warning, exit 0, when it is off), and 2 when the settings are invalid; it writes the result file only
  when `keep_results` is on.
  `src/lib/probe/script.test.ts::scripts/probe.ts::exits 0 when off or when nothing lasted, 1 on an incident with alert on, a warning with it off, and 2 on broken settings`
  `src/lib/probe/script.test.ts::scripts/probe.ts::writes the result file only when keep_results is on`
- `probe.yml` runs daily at 07:00 UTC and by hand, uploads the result as `probe-<run id>-<attempt>` for 90 days even
  when the run failed, and never runs two probes at once.
  `src/lib/probe/script.test.ts::probe.yml::runs daily at 07:00 UTC and by hand, one at a time, and keeps the result for 90 days even when the run failed`
- A release sums only the readable runs that started at or after the previous release's commit time and before the
  tag's: uptime is the share of page outcomes that were not down (slow counts as up), the percentiles use the pages
  that answered 200 and are left out when none did, an incident is counted per run, an unreadable file is skipped and
  counted, and no run in the window means nothing measured.
  `src/lib/probe/summary.test.ts::percentile::is the nearest rank`
  `src/lib/probe/summary.test.ts::summarize::measures nothing without runs in the window`
  `src/lib/probe/summary.test.ts::summarize::sums runs that were all up`
  `src/lib/probe/summary.test.ts::summarize::counts slow as up and down as not, and an incident per run`
  `src/lib/probe/summary.test.ts::summarize::leaves the response times out when no page answered 200`
  `src/lib/probe/summary.test.ts::summarize::skips and counts what it cannot read`
- The summary becomes the flat `production_*` numbers in `metrics.json` `extra` and reads back from them; a field not
  measured is left out, never 0, and `extra` is left out when the probe was not measured.
  `src/lib/probe/summary.test.ts::toExtra and fromExtra::names the metrics.json extra fields`
  `src/lib/probe/summary.test.ts::toExtra and fromExtra::reads back what toExtra wrote, and nothing else`
  `src/lib/metrics.test.ts::buildMetrics::the production probe::adds the probe summary as extra`
  `src/lib/metrics.test.ts::buildMetrics::the production probe::leaves extra out when the probe was not measured`
- The overview PDF's quality page shows one line for the probe, passing only when there was no incident, and a
  `metrics.json` with `extra` is still accepted.
  `src/lib/probe/summary.test.ts::probeText::is one line for the quality page`
  `src/lib/overview/quality.test.ts::qualityView, the production probe::shows the production probe from metrics.json extra`
  `src/lib/overview/quality.test.ts::qualityView, the production probe::keeps accepting a metrics.json with extra`
- The release step in `release-assets.yml` does nothing when `release_summary` is off or there is no previous release,
  and a failure there is a warning that never stops the release.
  `src/lib/probe/script.test.ts::the release step::does nothing when release_summary is off or there is no previous release, and never stops the release`
