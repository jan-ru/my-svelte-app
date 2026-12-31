# Workflows

What runs automatically, grouped by the stage it belongs to. Each GitHub workflow carries its stage in its name: **CI (merge gate)**, **API docs (deploy)**, **Release assets (deploy)**, **NYU data check (scheduled)**, **Source contract check (scheduled)**, **Production probe (scheduled)** and **Daily report (scheduled)**. This page is read from `.github/workflows/`, `.github/dependabot.yml`, `vercel.json` and the repository rulesets; Vercel's dashboard settings are not covered.

## The four stages

| Stage | What runs | Defined in | Trigger | Blocks a merge? |
|---|---|---|---|---|
| **Development** (feedback while a branch is open) | `lighthouse`, with each page's change against the latest release in the job summary ([below](#lighthouse-by-page)) | `ci.yml` | PR, and push to `main` | No, on purpose: scores wobble on shared runners |
| | API docs build (TypeDoc warnings) | `docs.yml`, `build` job | PR that touches `src/lib/**` or the docs config | No |
| | Vercel preview deployment | Vercel Git integration | Every PR | No |
| | The same commands on your machine | `package.json` scripts | You | n/a |
| **Merge gate** (must be green to merge) | `test` | `ci.yml` | PR, and again on push to `main` | **Yes**, the only required check |
| **Deployment** (publishes a release) | Release: the tag, by hand ([RELEASING.md](../RELEASING.md)); then the overview PDF, `metrics.json`, `lighthouse.json` and `sbom.cdx.json` at the tag, and the full release through jan-ru/.github's shared workflow | `release-assets.yml`, `build` and `release` jobs | A release tag, or by hand for a tag (`dry_run` on by default) | n/a |
| | Production deploy of the app to Vercel | `release-assets.yml`, `deploy` job; `vercel.json` turns off Vercel's deploys of `main` | After the release | n/a |
| | API reference to Cloudflare Pages | `docs.yml`, called by `release-assets.yml` | After the release, or by hand | n/a |
| | Overview PDF preview | `release-assets.yml`, `build` job | PR that touches the overview's inputs | No |
| | `metrics.json` for jan-ru/control-tower | `ci.yml`, `metrics` job | Every push to `main`, after `test` and `lighthouse` | n/a |
| **Scheduled** (runs on a clock, not on a change) | NYU data check | `check-data.yml` | Monthly on the 1st at 06:00 UTC, or by hand | n/a |
| | Source contract check: each model of FMP, Yahoo and Eulerpool is fetched live and checked against its shape; a changed response or a rejected key fails the run ([observability.md](observability.md#source-contract-check)) | `check-sources.yml` | Weekly on Monday at 06:00 UTC, or by hand | n/a |
| | SheetJS check: a newer release or an advisory opens an issue ([quality](quality/README.md#what-to-watch)) | `check-sheetjs.yml` | Monthly on the 1st at 06:30 UTC, or by hand | n/a |
| | Production probe: the pages in `probe.config.json`, status and response time; a lasting failure fails the run ([observability.md](observability.md)) | `probe.yml` | Daily at 07:00 UTC, or by hand | n/a |
| | Daily report: this repository's report on itself, made by jan-ru/control-tower's shared workflow (its ADR-0050 to ADR-0052) and sent to `https://report.jrmuller.nl`, behind a login | `report.yml` | Daily at 05:17 UTC, or by hand | n/a |
| | Dependency updates (npm and GitHub Actions) | `dependabot.yml` | 1st and 15th, 05:00 UTC; security updates independently | n/a |

## The merge gate

The ruleset `Protect_main` requires a pull request and a passing `test` check, and the check is strict: the branch must be up to date with `main` before it can merge (switched on 2026-11-13). It asks for no approvals. Repository admins can bypass the ruleset (bypass mode "always"). A second ruleset, `Basic_Rules`, forbids deleting or force-pushing any branch.

Because the check is strict, the tree that merges is the tree `test` passed on. When another PR lands first, the branch has to be updated (the "Update branch" button, or `@dependabot rebase` on a Dependabot PR) and `test` runs again, about 2 minutes.

The gate runs as three jobs side by side (#215), and the same commands work locally:

```sh
# static
gitleaks git --redact --log-opts="origin/main..HEAD" .   # pull requests only: no secret in the commits it adds
pnpm run check          # svelte-check, strict
pnpm run lint           # typescript-eslint strictTypeChecked, eslint-plugin-svelte
pnpm run format:check   # Biome
pnpm run deps           # knip: no unused or undeclared dependency
pnpm run check:ts-only  # no .js, .mjs, .cjs or .jsx
pnpm audit --prod --audit-level=high

# unit
pnpm run test:coverage  # Vitest, with the coverage floor on src/lib

# e2e
pnpm run build
pnpm run test:e2e       # every page in Chromium, with and without JavaScript, and axe
                       # (locally, once: pnpm exec playwright install --with-deps chromium)
```

A fourth job, `test`, waits for the three and passes only if all three passed; it is the check the ruleset requires. The `e2e` job runs in Playwright's own container image (`mcr.microsoft.com/playwright:v<version>-noble`), which already holds Chromium and the system libraries it needs, so CI installs nothing for the browser. The image brings a Node of its own, so the job still sets up the project's Node 26. Its tag must match the `@playwright/test` version in `pnpm-lock.yaml`: `src/lib/playwright-pin.test.ts` fails until a Dependabot bump of the package is followed by the tag in `ci.yml`.

A failed `e2e` run uploads the Playwright report as an artifact for 7 days.

The secret scan ([jan-ru/control-tower ADR-0011](https://github.com/jan-ru/control-tower/blob/main/docs/adr/0011-secret-scanning.md)) runs first, on pull requests only, over exactly the commits the pull request adds (its base to its head). It runs the shared gitleaks action of [jan-ru/.github](https://github.com/jan-ru/.github) (its ADR-0002), pinned by commit in `ci.yml`: the gitleaks release and its SHA-256 live in that action, and Dependabot moves them through the pin. It uses the allowlists in `.gitleaks.toml`, each with the reason its matches are not secrets. Any finding fails `test`. The output is redacted and no report is kept. A false positive goes into `.gitleaks.toml` in the same pull request, where it is reviewed like any change to the gate. A real secret that reached a pull request is already on GitHub, so revoke it.

## Deployment

Where each part goes:

```mermaid
flowchart LR
  DB[Dependabot] --> PR[Pull request]
  PR -->|merge once test is green| MAIN[main]
  MAIN --> TAG[Release tag]

  PR -->|every push| VP[Vercel preview]
  TAG -->|release-assets.yml| REL[Full release<br/>PDF and metrics.json]
  REL -->|deploy| VPROD[Vercel production<br/>the app]
  REL -->|docs.yml| CF[Cloudflare Pages<br/>API reference]
```

- **The app** goes to production only from a release: `release-assets.yml` uploads the tag to Vercel, which builds it with its production environment variables ([jan-ru/.github ADR-0001](https://github.com/jan-ru/.github/blob/main/docs/adr/0001-releases-from-one-shared-workflow.md)). `vercel.json` turns off Vercel's own deploys of `main`; every PR still gets a preview. The Vercel checks appear on a PR, but none of them is required.
- **The API reference** goes to Cloudflare Pages (<https://my-svelte-app-docs.pages.dev/>) after a release, or by hand from `main` or a tag. A pull request that touches `src/lib/**`, `typedoc.json`, `tsconfig.json`, `package.json`, `pnpm-lock.yaml` or `docs.yml` itself only builds it. Deployments run one at a time and a newer one waits for a running one.
- **A tag is the only way to production.** It builds the release assets, creates the release, then deploys the app and the API reference ([RELEASING.md](../RELEASING.md)).
- **One repository.** For one day (2026-11-19) development ran in a private copy that published snapshots here; that was undone the same day ([ADR-011](adr/0011-one-public-repository.md)).

## Metrics for control-tower

jan-ru/control-tower collects one `metrics.json` per repository (its ADR-0002: it pulls the file, nothing here pushes). Since 2026.11.23 it reads the file attached to each release (control-tower #16), which `release-assets.yml` builds at the tag with the same script. On every push to `main`, the `metrics` job in `ci.yml` runs after `test` and `lighthouse`, whatever their result. `scripts/build-metrics.ts` builds the file from the reports those jobs kept, using `src/lib/metrics.ts`, and the job uploads it as the artifact `metrics` for 90 days. The format is control-tower's `schema/metrics.v1.schema.json`. A field that was not measured is left out, never written as 0:

| Field | From |
|---|---|
| `quality.coverage_pct` | Vitest line coverage of `src/lib` (`coverage/coverage-summary.json`); left out when a unit test failed |
| `quality.tests` | Vitest plus Playwright; a test that passed on retry counts as passed |
| `quality.type_errors`, `quality.lint_errors` | `0` when `pnpm run check` or `pnpm run lint` passed (both fail on any error); left out when they failed |
| `security.vulnerabilities` | `pnpm audit` over every dependency, the same scope cap-tools reports, so the counts compare. The `test` gate itself audits runtime dependencies only |
| `security.scorecard` | OpenSSF Scorecard of the repository during a release run: the `scorecard` job in `release-assets.yml` runs the command-line tool through the shared Scorecard action of jan-ru/.github (its ADR-0002; the version and its SHA-256 live there, moved by Dependabot through the pin) in default mode with its read-only token and no checkout, and `build` adds the result (jan-ru/control-tower ADR-0005 and ADR-0009). Each check scored `-1` is left out; the whole field is left out when Scorecard fails or decides nothing. Releases only, not the `main` file of `ci.yml` |
| `security.secrets_found` | The number of secrets gitleaks finds in the files tracked at the tag, with `.gitleaks.toml`: the `build` job of `release-assets.yml` scans the checkout with the shared gitleaks action of jan-ru/.github before anything is installed or built (jan-ru/control-tower ADR-0011). Measured, not a gate. Left out when the scan fails, including a manual run for a tag from before the scan existed. Releases only |
| `performance.lighthouse` | The Lighthouse scores of the home page `/`: from the `lighthouse` job on `main`, and from `lhci collect` over the tag's build in `release-assets.yml` for a release. Left out when Lighthouse failed |
| `gates` | `test`, the one required check |
| `extra.production_*` | The production probe since the previous release: runs, uptime, p50 and p95 response time, incidents (`scripts/probe-summary.ts`, [observability.md](observability.md#the-summary-per-release)). Releases only; left out when not measured |

The steps that keep reports and the `metrics` job run only in `jan-ru/my-svelte-app`, not in forks.

## Lighthouse by page

`metrics.json` keeps the home page's scores, in the shape control-tower reads. Every audited page (`lighthouserc.json`) is kept beside it, so a drop on any page shows over time (#224):

- **At a release**, `release-assets.yml` writes `lighthouse.json`, the four category scores of each page at the tag, and attaches it to the release. The quality page of the PDF shows them as a table, each change against the previous release's `lighthouse.json`, and the run adds a warning per regression.
- **On every PR and push to `main`**, the `lighthouse` job compares its run with the latest release's `lighthouse.json` and writes the same table into the job summary, with a warning per regression. It runs also when `lhci autorun` failed an assertion.

A **regression** is a drop of 10 points or more in performance, or any drop in accessibility, best practices or SEO. Each page is audited once per run, and performance moves by several points between runs on a shared runner; the other three are checks that pass or fail, so they do not wobble. None of this is a merge gate: performance stays a warning in `lighthouserc.json`, and the other three keep their 0.9 floor there, which `autorun` reports on each PR and which the release review reads on the PDF. The code is `src/lib/lighthouse.ts` (pure) and `scripts/lighthouse-report.ts`; `pnpm run lighthouse:report .lighthouseci --against latest` runs the comparison locally after an `lhci` run.

## Things to know

- A merge deploys nothing. Production follows a release, and the shared release workflow refuses a tag whose PR did not pass `test`. The run of `test` on `main` after a merge is a signal after the fact; with the check strict it should only fail for a reason the tree does not explain, such as a flaky test or a new advisory in `pnpm audit`.
- `pnpm audit` is part of `test` but its result depends on the day, not on the change: a new advisory in a runtime dependency fails every open PR until it is handled.
- The ruleset binds to the job name `test`, which is now the final job that waits for `static`, `unit` and `e2e`. If it is renamed, change the ruleset in the same PR, or every PR waits for a check that never reports. A new gate job goes into its `needs` and its check.
- Changing `docs.yml` triggers the API docs workflow, because the file is in its own path filter.
- Actions are pinned by commit SHA with the version in a comment; Dependabot moves both together.
