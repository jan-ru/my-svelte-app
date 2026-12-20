# Observability

What watches production, and what to do when it says something is wrong. The decision is [ADR-018](adr/0018-production-probe.md); the open question of a destination for the app's own events is #223.

## The production probe

`.github/workflows/probe.yml` runs once a day at 07:00 UTC (and by hand: Actions → Production probe → Run workflow). `scripts/probe.ts` requests each page in `probe.config.json` on production, anonymously and without cookies, and records its status, its response time and how many checks it took. Nothing else: no headers, no body, no secret.

- `/` and `/industries` are usually served from Vercel's cache; `/financials` always runs the server (the locked page is rendered for every anonymous request), so a failing server function is noticed too.
- A page is **down** on a timeout, a network failure or any status but 200, and **slow** when a 200 takes longer than `slow_ms`. A page in trouble is checked again, up to `attempts` checks `retry_delay_s` apart. Only a page still down or slow at its last check makes the run an **incident**.
- The logic is pure and tested in `src/lib/probe/`; the script and the workflow only do the I/O.

### Settings: `probe.config.json`

| Setting | Default | What it does |
|---|---|---|
| `enabled` | `true` | `false` turns the probe off: the run starts and stops with success |
| `base_url` | production | `https:`, no trailing slash |
| `pages` | `/`, `/industries`, `/financials` | paths, no query |
| `timeout_ms` | 10000 | a request still running is a timeout |
| `slow_ms` | 3000 | a 200 slower than this is slow; below `timeout_ms` |
| `attempts` | 3 | checks of a page in trouble, 1 to 5 |
| `retry_delay_s` | 60 | between checks |
| `alert` | `true` | an incident fails the run, so GitHub emails the owner |
| `keep_results` | `true` | each run's result is kept as an artifact |
| `release_summary` | `true` | a release sums the kept results into `metrics.json` |

A test reads the file (`src/lib/probe/config.test.ts`), so a broken setting fails CI, not the scheduled run. The schedule itself is the cron line in `probe.yml`, which GitHub reads from there.

### Limits

- Once a day is a coarse check: an outage that starts after a run is noticed at the next one, up to a day later, and one that ends before it is not seen at all. For more, change the cron line in `probe.yml` (`*/30 * * * *` is every 30 minutes); a run by hand checks at once.
- GitHub may start a scheduled run late or drop it when it is busy. `production_probe_runs` shows how many runs a release summed.
- GitHub disables a schedule after 60 days without activity in the repository; re-enable it under Actions.
- Pages behind the login are not probed: that would need a test account's session as a secret.

## Source contract check

`.github/workflows/check-sources.yml` runs every Monday at 06:00 UTC (and by hand: Actions → Source contract check → Run workflow), and `pnpm run check:sources` runs it locally. For FMP, Yahoo Finance and Eulerpool it calls each model's fetcher (`src/lib/server/providers/`) for AAPL and checks the answer against the model's shape (`MODEL_CHECKS`). It sorts each answer (`contract.ts`):

| Outcome | Means | Run |
|---|---|---|
| `ok` | The expected shape, with rows where a company must have them | passes |
| `drift` | A shape the parser refuses, an empty statement or price list, or "Unexpected response" | **fails** |
| `credentials` | The provider rejected the key | **fails** |
| `unavailable` | A rate limit, a plan without the model, a timeout or a 5xx | passes, listed in the job summary |

A failed run emails the owner. The job summary lists every model's outcome; it and the test names carry only the source, the model and the outcome, never a key, URL, upstream text or response. A source whose key is not set is skipped, so a missing secret passes silently: check the summary.

Secrets: add `FMP_API_KEY` and `EULERPOOL_API_KEY` as GitHub Actions secrets (Settings → Secrets and variables → Actions), with the same values as in Vercel. Yahoo needs none.

When it fails: `drift` means the provider changed a response. Run `pnpm run check:sources` with the keys to see which model, fix the parser in `fmp.ts`, `fmp-info.ts`, `yahoo-parse.ts` or `eulerpool-parse.ts`, and add a test with the new shape. `credentials` means the key was revoked or rotated: update the secret and the Vercel variable. The same model `unavailable` for several weeks is a plan change: check the provider's plan.

## When an alert arrives

The email says the *Production probe* run failed.

1. Open the run: its summary has a table of each page's outcome, status, time and checks.
2. Check [Vercel's status page](https://www.vercel-status.com/) and the project's runtime log in Vercel (it keeps only a short window on Hobby: look soon). The app's own events are described in [logging.md](logging.md).
3. Check what was deployed last: the latest release and its `deploy` job in `release-assets.yml`.
4. If the last release caused it, roll back as [RELEASING.md](../RELEASING.md) says (Vercel's Instant Rollback, or a manual run of `release-assets.yml` for the previous tag).
5. A single failed run that the next run does not repeat needs no action.

## What is kept, where and for how long

| What | Where | Kept |
|---|---|---|
| Each probe run's result (`probe-result.json`) | the artifact `probe-<run id>-<attempt>` of the run | 90 days |
| The summary per release | `metrics.json` `extra` (`production_*`) and the overview PDF's quality page | with the release |
| The app's structured events | Vercel's runtime log | a short window on Hobby |

The repository is public, so the probe's runs, their summaries and the artifacts are public too; they hold only each page's path, status, response time and number of checks. The summary is part of each release, which is public as well.

## The summary per release

At a release tag, the `build` job of `release-assets.yml` downloads the probe artifacts created since the previous release tag's commit, and `scripts/probe-summary.ts` sums the runs that started in that window:

| Field | Meaning |
|---|---|
| `production_probe_runs` | runs summed |
| `production_uptime_pct` | share of page outcomes that were not down, one decimal |
| `production_response_p50_ms`, `production_response_p95_ms` | nearest-rank percentiles over page results with status 200 |
| `production_incidents` | runs whose outcome was incident |

A field left out was not measured: with `release_summary: false`, no previous release, no runs in the window, or a failed download, the fields and the PDF's figures are left out, never written as 0. A failure here never stops the release.
