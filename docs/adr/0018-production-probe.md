---
status: Accepted
date: 2026-12-09
decision-makers: Jan-Ru Muller (sole maintainer)
---
# ADR-018: A production probe before a log destination

- **Accepted:** 2026-12-09, with the probe (`docs/superpowers/specs/2026-12-09-production-probe-design.md`).
- **Component:** `src/lib/probe/`, `scripts/probe.ts`, `scripts/probe-summary.ts`, `.github/workflows/probe.yml`, `probe.config.json`

## Context

Nothing watched production (#223). The app writes structured events (`docs/logging.md`), but they reach only Vercel's runtime log, which keeps a short window on the Hobby plan. On Hobby, Vercel's log drains and Observability Plus need the Pro plan, so keeping the events means the app sending them to an outside service itself, with an account and one more secret. The move to Cloudflare (#175) would bring analytics with the platform.

## Decision

Watch production from outside first, with a scheduled probe in GitHub Actions: every 30 minutes it requests a few pages anonymously and records status and response time. It alerts (a failed run, which GitHub emails) only on trouble that lasts through every retry, keeps each run's result for 90 days, and each release sums the results since the previous one into `metrics.json` `extra` and the overview PDF. Every part is switched in `probe.config.json`. The app's events get no destination yet.

## Consequences

- No app change, no secret, no outside account; the probe sees nothing private.
- It sees availability and response time as a visitor does, including the server function (through the anonymous `/financials`), but not the app's inner numbers: per-source failure rates, latency and cache hits stay in Vercel's short log. #223 stays open for those.
- GitHub's scheduler is coarse: runs can be late or dropped, and the schedule stops after 60 days without repository activity.
- Each release records production's uptime, response time and incidents since the last one, which control-tower shows.
