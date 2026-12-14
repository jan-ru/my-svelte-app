# Releases: the overview PDF, release notes, metrics and Lighthouse

`.github/workflows/release-assets.yml`, `scripts/build-overview.ts`, `scripts/release-notes.ts`, `scripts/build-metrics.ts`,
`scripts/lighthouse-report.ts`, `scripts/release-lighthouse.ts`, `src/lib/overview/`, `src/lib/metrics.ts`,
`src/lib/lighthouse.ts`, `lighthouserc.json`

- **Date:** 2026-12-09
- **Status:** written after the fact; describes the code as it is at release 2026.12.09
- **Issues:** #152 (`metrics.json`), #156 (the overview PDF), #161 (release through the shared workflow), #166
  (Lighthouse at the tag), #167 (Scorecard), #224 (Lighthouse by page), #246 (SBOM), #223 (the probe's release summary)
- **Decision record:** none of its own here. jan-ru/.github ADR-0001 (releases from one shared workflow) and ADR-0002
  (shared Scorecard and gitleaks actions); jan-ru/control-tower ADR-0003 (the `metrics.json` schema), ADR-0005 and
  ADR-0009 (Scorecard), ADR-0008 (SBOM) and ADR-0011 (secrets). ADR-018 gives the probe a theme in `ADR_THEMES`.

This replaces nothing: `2026-11-22-release-overview-pdf-design.md` stays as the record of the plan. Where the code
moved away from it, see [Where the code moved from the first design](#where-the-code-moved-from-the-first-design).
The probe that feeds `extra.production_*` is in `2026-12-09-production-probe-design.md`.

## Goal

A release tag produces everything a release carries, with no manual step after the push: the full GitHub release with
its notes, an A4 overview PDF, `metrics.json` for jan-ru/control-tower, `lighthouse.json`, `sbom.cdx.json`, and then
the production deploy and the API reference. The checks run at the tag, and a red check shows in the figures instead of
stopping the assets. How to cut a release by hand is in `RELEASING.md`; which workflows run when is in
`docs/workflows.md`.

## Decisions

| Question | Decision |
|---|---|
| What makes a release | A pushed tag `YYYY.0M.0D` (CalVer). `release-assets.yml` does the rest. |
| Who writes the GitHub release | The shared workflow of jan-ru/.github (ADR-0001): it guards the tag, takes the notes from the tag's `CHANGELOG.md` section, creates a full release and attaches the assets. This repository's job `release` only calls it. |
| Pre-release or full | Full (`latest: true`). A release is what is deployed. Older releases stay pre-releases as history. |
| What a red check does | Nothing to the assets. `check`, `lint`, unit, e2e and Lighthouse are `continue-on-error`; their outcomes feed `metrics.json` and the PDF. |
| Read-only build | `build` holds a read-only token and writes nothing to GitHub. Writing is the shared `release` job, which runs no code of this repository. |
| Not measured | A field that was not measured is left out of `metrics.json`, never written as 0 or null (control-tower's rule). The PDF says "not measured". |
| PDF engine | HTML from `src/lib/overview/`, printed by Playwright's Chromium. Mermaid is drawn from `node_modules`, no CDN. |
| Curated or generated | Prose is curated in `docs/overview.md` and found by heading; everything else is generated from files, git and `gh`. |
| Lighthouse | Measured and compared, never a gate. A release's `lighthouse.json` is what the next one is compared with. |
| SBOM | The CycloneDX file of the tag's lockfile, attached for control-tower's OSV lookup. A failure leaves it out. |

## The workflow (`release-assets.yml`)

Triggers: a push of a tag matching `20[0-9][0-9].[0-9][0-9].[0-9][0-9]`; a pull request that touches the PDF's inputs
(the `paths` list in the file); and `workflow_dispatch` with `tag` and `dry_run` (default true). Concurrency is
grouped per tag and never cancels.

| Job | Runs | Does |
|---|---|---|
| `plan` | always | Resolves `tag` and `publish`. A tag push publishes; a manual run publishes only with `dry_run` off; a PR has no tag and does not publish. A tag that is not `YYYY.0M.0D` fails. |
| `scorecard` | when there is a tag | Runs OpenSSF Scorecard through the shared action of jan-ru/.github, without a checkout. The step is `continue-on-error`; its result is kept as the artifact `release-scorecard`. |
| `build` | after `plan` and `scorecard`, whatever `scorecard` did | Checks out the tag with full history, measures, and writes `assets/`; see below. |
| `release` | when `publish` | The shared `release.yml` of jan-ru/.github, pinned by SHA, with `changelog: CHANGELOG.md`, `latest: true` and the artifact `release-assets`. Permissions: `contents: write`, `pull-requests`, `checks` and `statuses` read. |
| `deploy` | after `release` | Vercel production deploy of the tag with `vercel@66.6.0`; one at a time (`vercel-production`). |
| `api-docs` | after `release` | Calls `docs.yml` for the tag. |

`build` runs, in order: the gitleaks count (tag only), Node 24 with Corepack and `pnpm install --frozen-lockfile`,
Playwright's Chromium, then at a tag `pnpm run check`, `pnpm run lint`, `pnpm run test:coverage` (Vitest JSON report),
`pnpm run build` and `pnpm run test:e2e` (Playwright JSON report), `lhci collect`, the probe summary, `metrics.json`,
`lighthouse.json`, `sbom.cdx.json`, the Scorecard and secrets additions to `metrics.json`, and the PDF. Everything
ends in `assets/`, uploaded as the artifact `release-assets` for 14 days.

On a pull request there is no tag: none of the measuring steps runs, and `build-overview.ts` builds
`my-svelte-app-overview-preview.pdf` from `HEAD`. A release PR shows its PDF this way before the tag.

A manual run uses the tag's own scripts and lockfile. A tag from before the workflow existed has no
`build-overview.ts`, so it cannot be rebuilt. A tag that has a release is never moved; an unreleased bad tag is deleted
and cut again (`RELEASING.md`).

## The overview PDF

`node scripts/build-overview.ts --out <file.pdf> [--release <tag>] [--metrics <metrics.json>] [--lighthouse <lighthouse.json>]`.
`scripts/build-overview.ts` is the only part that reads files and runs `git`, `gh` and the browser. `src/lib/overview/`
is pure and imports relatively with `.ts`, because Node runs the script directly.

With `--release` it describes that tag (check it out first). Without, it is a preview of `HEAD`: the cover says so, the
file is `-preview.pdf`, and quality is "not measured" unless `--metrics` is given. The file name is
`my-svelte-app-overview-<tag>.pdf`.

### Inputs

| Page | Input | Module |
|---|---|---|
| Cover | Tag, tag date (`git log -1 --format=%cs`), short commit, the list of sources | `document.ts` |
| The design at a glance | `## 1. The design at a glance` of `docs/overview.md`, whole, with the mermaid diagrams | `curated.ts`, `pages.ts` |
| Design decisions | `docs/adr/NNNN-*.md`: the `status:` and `date:` frontmatter and the `# ADR-NNN: Title` heading; accepted ADRs grouped by `ADR_THEMES`; an intro paragraph from `## 2. Design decisions` | `adr.ts` |
| Release history | Each `## [YYYY.0M.0D] — YYYY-MM-DD` section of `CHANGELOG.md`: version, date and the opening paragraph; the `| When | Theme |` table of `## 3. Release history` for the time before the first release | `changelog.ts`, `curated.ts` |
| Quality | `metrics.json` of the run (`--metrics`), the per-page Lighthouse table (`--lighthouse`), and the *Health at a glance* section of `docs/quality/README.md` | `quality.ts`, `pages.ts` |
| Roadmap | Open issues from `gh issue list`, the PRs merged since the previous tag, and the `| Lane | Later |` table of `## 5. Roadmap` | `roadmap.ts` |

Curated parts are found by heading and table header, and the build fails naming the missing one. Relative links in the
curated Markdown are rewritten to the file's version on GitHub at the tag (`links.ts`), because a PDF has no
neighbours. Text that comes from GitHub (issue and PR titles) is escaped; Markdown from this repository is rendered by
`marked`.

### ADRs and themes

- `parseAdr` accepts the status `Accepted`, `Proposed` or `Superseded by ADR-NNN`, and refuses anything else, a missing
  frontmatter or heading, and a heading number that differs from the file name.
- `ADR_THEMES` gives each accepted ADR one of `Data`, `Pages`, `Access`, `Valuation`, `Code`, `Delivery` (`THEME_ORDER`
  is the page order). An accepted ADR without a row fails `decisionsView`, and a test fails until it has one. A
  superseded or proposed ADR has no theme.
- The page prints a count line ("N ADRs: a accepted, p proposed, s superseded"), the groups, then
  `Superseded: ADR-010 → ADR-011` and `Still proposed: …` notes.

### Roadmap and lanes

- The lanes (`LANES`, in order): `lane:valuation`, `lane:financials`, `lane:reference`, `lane:design-system`,
  `lane:releases`. An issue's lane is its first matching label.
- An open issue without a lane label goes in an `Unsorted` row with a warning; one with two lane labels goes in the
  first and warns.
- *Landed* is the PRs whose `(#NNN)` ends a subject in `git log <previous tag>..<tag>`, each read with `gh pr view`.
  A PR takes its own lane label, or else the lane of an issue it closes; otherwise `Unsorted` and a warning.
  Dependabot PRs (label `dependencies`) are counted in one line, not listed. A lane lists at most 8 items, then
  "+n more". An empty cell shows "—".
- A number that is not a pull request of this repository is skipped with a warning. Any other `gh` failure fails the
  build.
- The previous tag is the newest release tag merged into the ref and not the tag itself. With none, *Landed* covers all
  history.
- *Later* comes from `docs/overview.md`; a row for a lane that does not exist is refused.
- Warnings go to stderr, as `::warning::` annotations in Actions.

### Quality page

One row per figure, each judged ok, failed or not measured: tests (Vitest plus Playwright), line coverage of `src/lib`
against the floor `COVERAGE_FLOOR_LINES` (95, kept equal to `vitest.config.ts` by a test), type errors, lint errors,
advisories over all dependencies (ok when no critical or high), and the production probe since the last release (ok
when no incident). With metrics but no count the step failed and the row says "failed". Without metrics every row says
"not measured". Below the rows: the Lighthouse table and the health table.

### Printing

`build-overview.ts` loads the HTML into Chromium, adds `node_modules/mermaid/dist/mermaid.min.js`, runs mermaid with
the `neutral` theme, waits until every `pre.mermaid` holds an `svg`, and prints A4 with backgrounds. The footer
(`date · file name` and `page/pages`) is `page.pdf`'s `footerTemplate`.

## Release notes

`scripts/release-notes.ts <tag>` prints the tag's `CHANGELOG.md` section, word for word, through `releaseNotes` in
`src/lib/overview/changelog.ts`. It fails when there is no section for the version. A release heading must read
`## [YYYY.0M.0D] — YYYY-MM-DD` (a `.N` suffix is accepted); `## [Unreleased]` is left out. The workflow no longer
calls this script: the shared release workflow reads the section itself and refuses a missing or empty one. The script
is for checking, locally, what it will find. The section's opening paragraph is also the release's row on the history
page.

## `metrics.json`

`scripts/build-metrics.ts <reports-dir>` prints the file; `buildMetrics` in `src/lib/metrics.ts` is pure and measures
nothing. The schema is jan-ru/control-tower's `schema/metrics.v1.schema.json`. The workflow runs the script with
`GITHUB_SHA` and `GITHUB_REF` set to the tag's commit and `refs/tags/<tag>`.

| Field | From |
|---|---|
| `schema_version`, `repo`, `commit`, `ref`, `measured_at` | The environment and the clock. The build throws when the repository, commit or ref is missing. |
| `source.run_url` | `GITHUB_SERVER_URL` and `GITHUB_RUN_ID`; left out without them. |
| `quality.tests` | Vitest and Playwright JSON summed. Pending and todo count as skipped; a flaky test counts as passed. |
| `quality.coverage_pct` | `coverage-summary.json`, line percent to one decimal; left out when a unit test failed. |
| `quality.type_errors`, `quality.lint_errors` | `0` when the step's outcome was `success`; otherwise left out. |
| `security.vulnerabilities` | `pnpm audit --json`, moderate mapped to medium, scanner `pnpm-audit`. |
| `security.scorecard` | The Scorecard result, added with `jq` after the build when the `scorecard` job produced one. |
| `security.secrets_found` | The gitleaks count of the tag's files, added with `jq` when the scan succeeded. |
| `performance.lighthouse` | The scores of the home page (`LIGHTHOUSE_PATH` = `/`), category `best-practices` renamed `best_practices`. |
| `gates` | `[{ name: 'test', passed }]`, passed only when check, lint, unit and e2e all succeeded. |
| `extra.production_*` | `production_probe_runs`, `production_uptime_pct`, `production_response_p50_ms`, `production_response_p95_ms`, `production_incidents`, from `reports/probe-extra.json`. The step is off when `release_summary` in `probe.config.json` is not true, and it leaves the fields out when there is no previous release, no runs, or an error. How the summary is made: `2026-12-09-production-probe-design.md`. |

A report that is missing or not valid JSON counts as not measured. Every field is checked, so a report that does not
parse leaves its field out rather than writing 0.

## `lighthouse.json` and the regression rule

- `lhci collect` runs at the tag over the build the e2e step made, with the pinned `@lhci/cli` and `lighthouserc.json`
  (six public pages: `/`, `/classification`, `/companies`, `/countries`, `/industries`, `/about`; one run each). The
  floors in `lighthouserc.json` (accessibility, best practices and SEO 0.9 as errors, performance 0.8 as a warning)
  are for `autorun` on pull requests, not for the release.
- `scripts/lighthouse-report.ts <lhr-dir> --out lighthouse.json` writes the report: `version: 1`, commit, ref,
  `measured_at` and the four category scores of every page, sorted by path. A page with no scores is left out; no
  scored page at all fails the script. It is attached to the release.
- `scripts/release-lighthouse.ts` reads a release's `lighthouse.json` with `gh release download`. It returns nothing
  for a release without one (the ones before #224) or one that is not a valid report.
- The PDF compares the tag's pages with the previous release's file and marks each regressed cell. With no earlier file
  it says there is nothing to compare with.
- A regression is a drop of 10 points or more in performance, or any drop in accessibility, best practices or SEO
  (`REGRESSION_POINTS`). A new page, or a run with nothing to compare with, has no change and no regression.
- A regression is a warning annotation, never a failure. In `ci.yml`, the `lighthouse` job writes the same table into
  the job summary against `--against latest`, also after a failed `autorun`.
- `lhci collect` failing leaves `performance.lighthouse` out of `metrics.json`, and no `lighthouse.json` is built.

## The SBOM

The `build` step `sbom.cdx.json` runs `pnpm dlx pnpm@12.26.0 sbom --sbom-format cyclonedx --lockfile-only` with package
manager version switching off (the repository pins pnpm 10, which has no `sbom`). It covers every dependency, dev ones
included, the same set `pnpm audit` counts. The file is kept only if `jq` finds `bomFormat == "CycloneDX"` and at least
one component. The step is `continue-on-error`: a failure leaves the file out and the release goes ahead.
jan-ru/control-tower checks the file against OSV on every collection (its ADR-0008).

## Where the code moved from the first design

- **Package manager and Node.** The design says `npm ci`, `npm run`; the workflow uses Corepack and pnpm on Node 24.
- **Jobs.** The design had `plan`, `release` (creates a pre-release first), `build`, `attach`. Now `build` runs first
  and the shared `release` workflow creates the release with all assets after it, so a failed `build` leaves no
  release. `attach` is gone; `scorecard`, `deploy` and `api-docs` are new.
- **Notes.** The design had `release-notes.ts` feed `gh release create`. The shared workflow reads `CHANGELOG.md`
  itself; the script remains as a local check.
- **Full release.** The design said `--prerelease`. Releases are full and `latest`; the earlier ones stay as they were.
- **Guard.** The shared workflow refuses a tag whose commit is not on `main` or not the merge of a PR that passed
  `test`. The design had no guard. The tag format is checked in `plan`.
- **Assets.** The design attached the PDF and `metrics.json`. Now also `lighthouse.json` and `sbom.cdx.json`.
- **Inputs.** `build-overview.ts` takes `--metrics` (refinement 1 of the design) and `--lighthouse`; there is no
  `--reports`. Without `--release` it builds a preview, which `release-assets.yml` builds on pull requests.
- **Footer.** `page.pdf`'s `footerTemplate`, not CSS `@page` (refinement 3).
- **History page.** No PR count per release (refinement 6); `prNumbers` is used for *Landed* only.
- **Decisions page.** The count line includes proposed ADRs; the design counted accepted and superseded.
- **Quality page.** Beside the design's figures it now has the probe row, the Lighthouse table, and the heading
  `## 4. Quality review` in `overview.md` is the source of its intro.
- **Landed.** A number that `gh` cannot resolve as a PR is skipped with a warning instead of failing.
- **`metrics.json` additions.** `security.scorecard`, `security.secrets_found` and `extra.production_*` were added to
  the design's figures (#167, the secrets count, #223).

## Testing

- `src/lib/overview/*.test.ts`: each pure part on small fixtures, and the real `docs/adr/`, `CHANGELOG.md`,
  `docs/overview.md` and `docs/quality/README.md`, so an edit that breaks parsing fails `pnpm test`.
- `src/lib/metrics.test.ts` and `src/lib/lighthouse.test.ts`: the report parsers, `buildMetrics`, the comparison and
  its Markdown and table renderings.
- The scripts (`build-overview.ts`, `build-metrics.ts`, `lighthouse-report.ts`, `release-notes.ts`,
  `release-lighthouse.ts`) have no unit tests; `src/lib/overview/release-workflow.test.ts` reads the workflow and runs
  its `plan` step with bash. The PDF is not compared byte for byte; a release PR's
  preview artifact is read by hand before the merge.
- `src/lib/overview/quality.test.ts` keeps `COVERAGE_FLOOR_LINES` equal to the floor in `vitest.config.ts`.

## Out of scope

- System fiches and an example-output page in the PDF.
- Rebuilding a tag from before `build-overview.ts` existed (2026.11.12, 2026.11.20).
- Enforcing Lighthouse scores on a release, or blocking a release on a red check.
- The `metrics` job of `ci.yml`, which writes the same file for `main` (`docs/workflows.md`).
- The probe and its summary: `2026-12-09-production-probe-design.md`.
- How control-tower reads `metrics.json`, `lighthouse.json` and `sbom.cdx.json`.

## Behaviour

Each statement cites the Vitest tests that prove it (jan-ru/control-tower ADR-0016), as `file::describe::test`.

- An ADR file is read from its frontmatter and heading, with the status `Accepted`, `Proposed` or `Superseded by`; an
  unknown status, a missing heading or frontmatter, or a number that differs from the file name is refused.
  `src/lib/overview/adr.test.ts::parseAdr::reads the number, title, status and date`
  `src/lib/overview/adr.test.ts::parseAdr::reads which ADR supersedes it`
  `src/lib/overview/adr.test.ts::parseAdr::refuses an unknown status, a missing heading or frontmatter, and a number that differs from the file`
- The decisions page counts ADRs by status and groups the accepted ones by `ADR_THEMES` in `THEME_ORDER`; an accepted
  ADR without a theme is refused.
  `src/lib/overview/adr.test.ts::decisionsView::counts by status and groups the accepted ones by theme in THEME_ORDER`
  `src/lib/overview/adr.test.ts::decisionsView::refuses an accepted ADR without a theme`
- Every ADR in `docs/adr/` parses, every accepted one has a theme, and `ADR_THEMES` names only ADRs that exist and are
  accepted.
  `src/lib/overview/adr.test.ts::the ADRs in docs/adr/::all parse, and every accepted one has a theme`
  `src/lib/overview/adr.test.ts::the ADRs in docs/adr/::ADR_THEMES names only ADRs that exist and are accepted`
- The changelog is read as release sections, newest first and without Unreleased; a heading in another shape or a version without a section is refused; the notes are the section body word for word; every release in the real file has notes.
  `src/lib/overview/changelog.test.ts::parseChangelog::reads the release sections, newest first, without Unreleased`
  `src/lib/overview/changelog.test.ts::parseChangelog::refuses a release heading in another shape`
  `src/lib/overview/changelog.test.ts::releaseNotes::is the section body, word for word`
  `src/lib/overview/changelog.test.ts::releaseNotes::refuses a version without a section`
  `src/lib/overview/changelog.test.ts::CHANGELOG.md::parses, and every release has notes`
- The history lists the releases oldest first with the lead of each, and PR numbers are the `(#NNN)` ending a subject,
  once each.
  `src/lib/overview/changelog.test.ts::historyRows::lists the releases oldest first with the lead of each`
  `src/lib/overview/changelog.test.ts::prNumbers::takes the (#NNN) at the end of each subject, once each`
- The curated parts of `docs/overview.md` are found by heading and table header, a missing one is refused, and the real
  files have every part.
  `src/lib/overview/curated.test.ts::parseOverview::reads the design section, the intros and the two curated tables`
  `src/lib/overview/curated.test.ts::parseOverview::refuses a missing section or table`
  `src/lib/overview/curated.test.ts::the real files::docs/overview.md has every curated part`
  `src/lib/overview/curated.test.ts::the real files::docs/quality/README.md has the health table`
- Relative links in curated Markdown are resolved against the file they were written in and pointed at GitHub at the
  release; absolute, anchor and root-relative links are left alone.
  `src/lib/overview/links.test.ts::absoluteLinks::resolves a link against the directory of the file it was written in`
  `src/lib/overview/links.test.ts::absoluteLinks::leaves absolute, anchor and root-relative links alone`
  `src/lib/overview/links.test.ts::blobBase::joins the repository URL, blob and the ref`
- A lane is the first lane label in `LANES` order, else Unsorted, and the gh JSON guards refuse anything that is not an
  issue or a list.
  `src/lib/overview/roadmap.test.ts::laneOf::is the first lane label in LANES order, or Unsorted`
  `src/lib/overview/roadmap.test.ts::the gh JSON guards::refuse anything else`
- The roadmap places issues and PRs by lane, and a PR without a label takes the lane of an issue it closes.
  `src/lib/overview/roadmap.test.ts::roadmapView::places issues and PRs by lane; a PR without a label takes the lane of an issue it closes`
- Anything without a lane goes in an Unsorted row with a warning, an issue with two lane labels warns, Landed is capped per lane with the rest counted, and a Later row for a lane that does not exist is refused.
  `src/lib/overview/roadmap.test.ts::roadmapView::adds an Unsorted row with a warning, and warns about two lane labels`
  `src/lib/overview/roadmap.test.ts::roadmapView::caps Landed and counts the rest`
  `src/lib/overview/roadmap.test.ts::roadmapView::refuses a Later row for a lane that does not exist`
- The overview is one HTML document with every page in order; the cover names the release, date and commit; the decisions and history pages count and group, with the early history first and no PR count.
  `src/lib/overview/document.test.ts::renderOverview::is one HTML document with every page in order`
  `src/lib/overview/document.test.ts::renderOverview::puts the release, date and commit on the cover`
  `src/lib/overview/document.test.ts::renderOverview::counts and groups the decisions`
  `src/lib/overview/document.test.ts::renderOverview::lists the early history, then the releases, with no PR count`
- Empty roadmap cells show a dash, dependency updates are counted, text from GitHub is escaped, the curated Later is shown, and mermaid blocks are left for the browser to draw.
  `src/lib/overview/document.test.ts::renderOverview::shows "—" for an empty Landed or Next cell, and the singular for one dependency update`
  `src/lib/overview/document.test.ts::renderOverview::escapes issue titles and shows the curated Later`
  `src/lib/overview/document.test.ts::esc and md::escape text and render Markdown, with mermaid blocks left for the browser`
- The quality page turns `metrics.json` into judged rows (including the probe row, from `extra`), says "not measured" for what is missing and "failed" when a step left its count out; a `metrics.json` is accepted only with schema version 1 and a repository; the coverage floor equals the one in `vitest.config.ts`.
  `src/lib/overview/quality.test.ts::qualityView::turns metrics.json into rows, each judged`
  `src/lib/overview/quality.test.ts::qualityView::says "not measured" for what is missing, and judges failures`
  `src/lib/overview/quality.test.ts::qualityView::says "failed" when metrics exist but a step left its count out, and "not measured" without metrics`
  `src/lib/overview/quality.test.ts::qualityView::labels the advisories row as all dependencies`
  `src/lib/overview/quality.test.ts::qualityView, the production probe::shows the production probe from metrics.json extra`
  `src/lib/overview/quality.test.ts::qualityView, the production probe::keeps accepting a metrics.json with extra`
  `vitest.config.ts`.
  `src/lib/overview/quality.test.ts::isMetrics::accepts a metrics.json and refuses anything else`
  `src/lib/overview/quality.test.ts::COVERAGE_FLOOR_LINES is the floor in vitest.config.ts`
- Test counts come from the Vitest and Playwright reports (pending and todo as skipped, flaky as passed), summed over
  the suites that reported.
  `src/lib/metrics.test.ts::vitestTests::counts pending and todo tests as skipped`
  `src/lib/metrics.test.ts::playwrightTests::counts flaky tests as passed`
  `src/lib/metrics.test.ts::sumTests::adds the suites that reported`
  `src/lib/metrics.test.ts::sumTests::is undefined when no suite reported`
- Coverage, audit counts and the Lighthouse home-page scores are read from their reports, and a report that cannot be
  read gives no value.
  `src/lib/metrics.test.ts::linePct::rejects a missing or impossible percentage`
  `src/lib/metrics.test.ts::pnpmAuditCounts::maps moderate to medium and names the scanner`
  `src/lib/metrics.test.ts::pnpmAuditCounts::rejects an audit that failed (an error object, no counts)`
  `src/lib/metrics.test.ts::lighthouseScores::takes the home page and renames best-practices`
  `src/lib/metrics.test.ts::lighthouseScores::leaves out a category Lighthouse could not score`
- A passing check or lint step measures zero errors; any other outcome leaves the count out.
  `src/lib/metrics.test.ts::errorsFromOutcome::is 0 for a passing gate step and unknown otherwise`
- `metrics.json` is built from every report, and what was not measured is left out, never written as 0 or null.
  `src/lib/metrics.test.ts::buildMetrics::builds the whole document from every report`
  `src/lib/metrics.test.ts::buildMetrics::leaves out everything that was not measured, never writing 0 or null`
- Coverage is dropped when a unit test failed and the gate is marked failed; the file is refused when it does not say which repository, commit and ref it measured.
  `src/lib/metrics.test.ts::buildMetrics::drops coverage when unit tests failed, and marks the gate failed`
  `src/lib/metrics.test.ts::buildMetrics::refuses to write a file that does not say what it measured`
- The probe's summary is added as `extra.production_*`, and `extra` is left out when the probe was not measured.
  `src/lib/metrics.test.ts::buildMetrics::the production probe::adds the probe summary as extra`
  `src/lib/metrics.test.ts::buildMetrics::the production probe::leaves extra out when the probe was not measured`
- `lighthouse.json` gives every page its scores sorted by path, leaves out a category or page with no score, and a
  report is accepted only in version 1 with scores from 0 to 1.
  `src/lib/lighthouse.test.ts::pagesFromResults::gives every page its scores, sorted by path, with best-practices renamed as in metrics.json`
  `src/lib/lighthouse.test.ts::pagesFromResults::leaves out a category Lighthouse could not score, a page with no scores and anything not a result`
  `src/lib/lighthouse.test.ts::isLighthouseReport::accepts a lighthouse.json`
  `src/lib/lighthouse.test.ts::isLighthouseReport::refuses another version, pages that are not a list, or a score outside 0 to 1`
- A performance drop of 10 points or more is a regression and a smaller one is not; any drop in accessibility, best practices or SEO is; a new page, or a run with nothing to compare with, has no change and no regression.
  `src/lib/lighthouse.test.ts::compareLighthouse::shows the change in points, and marks a performance drop of 10 points or more`
  `src/lib/lighthouse.test.ts::compareLighthouse::does not mark a smaller performance drop, the noise of one run`
  `src/lib/lighthouse.test.ts::compareLighthouse::marks any drop in accessibility, best practices or SEO`
  `src/lib/lighthouse.test.ts::compareLighthouse::gives a new page, or a run with nothing to compare with, no change and no regression`
- The comparison is written as a table with regressions in bold, or says there is nothing to compare with; the PDF
  table marks a regressed cell, names the release compared with, and is empty when the tag measured none.
  `src/lib/lighthouse.test.ts::comparisonMarkdown::is a table with regressions in bold, the release compared with and the list of regressions`
  `src/lib/lighthouse.test.ts::comparisonMarkdown::says when there is nothing to compare with`
  `src/lib/lighthouse.test.ts::lighthouseTable (the PDF quality page)::marks a regressed cell and names the release compared with`
  `src/lib/lighthouse.test.ts::lighthouseTable (the PDF quality page)::says so when no earlier release has scores, and is empty when the tag measured none`
- A tag push publishes, a pull request builds a preview only, a manual run publishes only with `dry_run` off, and a tag
  that is not `YYYY.0M.0D` fails.
  `src/lib/overview/release-workflow.test.ts::release-assets.yml::publishes a tag push, previews a pull request, publishes a manual run only with dry_run off, and fails a tag that is not YYYY.0M.0D`
- The workflow builds the PDF, `metrics.json`, `lighthouse.json` and `sbom.cdx.json` at the tag even when a check or
  test is red, and the shared `release` workflow attaches them to a full release only after `build` succeeds.
  `src/lib/overview/release-workflow.test.ts::release-assets.yml::builds the assets at the tag even when a check or test fails, and releases them only after build succeeds`
- The SBOM covers every dependency, is kept only when it is a CycloneDX document with components, and a failure leaves
  it out without stopping the release.
  `src/lib/overview/release-workflow.test.ts::release-assets.yml::keeps the SBOM of every dependency only when it is a CycloneDX document with components, and goes on without it`
