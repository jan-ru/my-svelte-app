# Supply-chain checks: SheetJS from its CDN, secrets, Dependabot

`src/lib/sheetjs.ts`, `scripts/check-sheetjs.ts`, `.github/workflows/check-sheetjs.yml`, `.gitleaks.toml`,
`.github/dependabot.yml`

- **Date:** 2026-12-09
- **Status:** written after the fact; describes the code as it is at release 2026.12.09
- **Issues:** #222 (SheetJS check), #169 (gitleaks), #249 (shared actions from jan-ru/.github), #196 (Dependabot
  schedule), #59 and #41 (Node pin, `@types/node`)
- **Decision record:** ADR-009 (Node LTS pin); jan-ru/control-tower ADR-0011 (secret scanning)

## Goal

Watch the three things in the dependency chain that a normal `pnpm install` and a code review do not watch: the one
package that Dependabot cannot see (SheetJS), secrets in the commits, and the automatic version bumps that must not move
the Node line.

## Decisions

| Question | Decision |
|---|---|
| Where `xlsx` comes from | `https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz` in `package.json`. SheetJS stopped publishing to npm after 0.18.5 and the npm copy has known advisories. |
| Who watches it | Not Dependabot, which cannot read the CDN. `check-sheetjs.yml` does, monthly. |
| What a changed download does | The lockfile pins the tarball's `integrity` hash, so `pnpm install --frozen-lockfile` refuses it. |
| What the check does when something is found | Opens an issue, or comments on the one still open. It never opens a pull request and never upgrades. |
| What the check does when a source cannot be read | Exits 1, so the run fails and GitHub emails the repository owner. A quiet pass would hide a dead check. |
| Where the secret scan runs | In the `static` job of `ci.yml`, on pull requests only, over the commits the PR adds. |
| Who owns the scanner | The shared gitleaks action of jan-ru/.github, pinned by commit. The gitleaks release and its hash live there. |
| What a false positive costs | An allowlist entry in `.gitleaks.toml`, in the same PR, with a `description` that says why it is not a secret. |
| Node LTS | Dependabot is told to skip `@types/node` major bumps; the Node line moves in one deliberate PR (ADR-009). |

## SheetJS

### Why it is outside Dependabot

`xlsx` is a runtime dependency (`package.json`, `dependencies`) that is a CDN tarball URL. It is read by `nyu.ts`
(NYU workbooks), `valuation-template.ts` and `valuation/template.ts` (the private-company template). Dependabot reads
registries, not this URL, so a new release or an advisory raises no pull request.

### The pure part (`src/lib/sheetjs.ts`)

The module imports nothing, because Node runs the script directly and CI installs nothing for it.

- `installedVersion(dependency)` reads `X.Y.Z` from a URL ending in `/xlsx-X.Y.Z.tgz`. Anything else, such as an npm
  range, gives `undefined`.
- `newestTag(tags)` takes the response of git.sheetjs.com's tags endpoint and returns the highest `vX.Y.Z`, compared
  number by number (0.20.10 is above 0.20.3). Tags that are not exactly `vX.Y.Z` (pre-releases), entries that are not
  records and a response that is not a list are skipped; no usable tag gives `undefined`.
- `advisories(data)` takes the GitHub `/advisories` response and keeps `id` (`ghsa_id`), `severity` (`unknown` when
  missing) and `url` (`html_url`). An entry without an id or a link is dropped. A response that is not a list gives
  `undefined`, so a changed API fails loudly instead of reading as "no advisories".
- `sheetjsReport(installed, newest, found)` returns `{ needed, summary, body }`. `needed` is true when the newest tag is
  higher than the installed version, or when there is at least one advisory. An older newest tag is not "newer". When
  `needed`, `body` is Markdown with the finding and an "Upgrade steps" section; otherwise it states that nothing is due.
- `ISSUE_TITLE` is the issue title the workflow opens and looks for again.

### The script (`scripts/check-sheetjs.ts`)

`node scripts/check-sheetjs.ts [report.md]`, also `pnpm run check:sheetjs`.

1. Reads the installed version from `package.json`.
2. Fetches `https://git.sheetjs.com/api/v1/repos/sheetjs/sheetjs/tags?limit=50`.
3. Fetches `https://api.github.com/advisories?ecosystem=npm&affects=xlsx@<installed>`, with `GITHUB_TOKEN` as a bearer
   token when it is set.
4. Prints the one-line summary. With a file argument and `needed`, writes the body to it; with no argument it prints the
   body. When `GITHUB_OUTPUT` is set it writes `needed=true|false` and `title=<ISSUE_TITLE>`.
5. Exits 1, with a `::error::` line, when the dependency is not a CDN version, a response is not OK, there is no
   release tag, or the advisory response is not a list.

This is the I/O edge of the feature; the decisions stay in `sheetjs.ts`, which the tests cover without a network.

### The workflow (`check-sheetjs.yml`)

- Runs on the 1st of each month at 06:30 UTC, and by hand (`workflow_dispatch`). Timeout 5 minutes.
- Token: `contents: read`, and `issues: write` on the one job. Nothing is installed; Node 24 only.
- When `needed` is `true`, a step searches open issues for one whose title equals the title exactly. If there is one it
  adds the report as a comment; otherwise it creates the issue with the label `lane:releases`. A month with nothing to
  do changes nothing.
- The owner reviews the issue. The upgrade steps in the body are: read the release notes and advisories; on a branch run
  `pnpm add https://cdn.sheetjs.com/xlsx-<version>/xlsx-<version>.tgz` and check that only `xlsx` changed in the
  lockfile; run `pnpm test` and `pnpm run check:data`; open a PR that closes the issue.

## Secrets

How the scan works and what it blocks: `docs/workflows.md`, "The merge gate". The secrets themselves are Vercel
environment variables, never committed (AGENTS.md, "Secrets").

- `ci.yml`, `static` job, runs `jan-ru/.github/actions/gitleaks` with `scan: commits`, from the PR's base to its head,
  and only for `pull_request`. A push to `main` brings commits already scanned. The checkout is full-depth for a PR.
- Any finding fails `static`, and so the required `test` check. Output is redacted; no report is kept.
- `release-assets.yml`, `build` job, runs the same action with `scan: tree` at the tag, before anything is installed.
  It only counts: `security.secrets_found` in `metrics.json`. `continue-on-error` is set, and a failed scan leaves the
  field out.
- Both read `.gitleaks.toml`. It extends gitleaks' default rules (`useDefault = true`) and has one `[[allowlists]]`
  entry: the placeholder `SESSION_SECRET` in smoke-test steps of plan documents, matched by the regex of the digits
  `0123456789abcdef` repeated. Its `description` says why.
- Rules for the file: every allowlist has a `description` that says why its matches are not secrets; never allowlist a
  real value; never print one (`--redact`). A change to the file is a change to the gate and goes through review. A real
  secret that reached a PR is already on GitHub, so it is revoked.

## Dependabot (`.github/dependabot.yml`)

- Two ecosystems, both on the cron `0 5 1,15 * *` (the 1st and 15th at 05:00 UTC, like finance-tools): `npm` for `/`,
  and `github-actions` for `/`. Security updates run on their own schedule.
- Actions are pinned by commit SHA with the version in a comment; Dependabot moves both together. This includes the
  pinned gitleaks and Scorecard actions of jan-ru/.github, so their tool versions move through that pin.
- `npm` ignores two major bumps:
  - `@types/node`, `version-update:semver-major`. The app stays on the Node LTS line in `engines` (24); the pin is in
    `package.json` `engines`, `.nvmrc`, the CI workflows and `@types/node`, and moves in one deliberate PR (AGENTS.md,
    ADR-009). `node-pin.test.ts` keeps the four equal and checks this ignore rule is present.
  - `typescript`, `version-update:semver-major`. svelte-check reaches TypeScript 7 only through an experimental flag
    beside TypeScript 6, and its peer range `^5 || ^6` makes `pnpm install --frozen-lockfile` fail. Revisit when it
    lists 7.
- `xlsx` is not in Dependabot's reach; see SheetJS above.

## Testing

- `src/lib/sheetjs.test.ts` covers the four pure functions with fixed data and no network. One test reads the real
  `package.json`, so a change of the `xlsx` URL to something unparseable fails it.
- `src/lib/node-pin.test.ts` covers the Node line and the `@types/node` ignore rule in `dependabot.yml`.
- `src/lib/sheetjs-workflow.test.ts` runs the script with a stand-in fetch and the issue step with a stand-in `gh`, and
  reads `.gitleaks.toml`, the gitleaks step in `ci.yml`, the lockfile and the `typescript` ignore. The workflow is also
  exercised by its monthly run, `workflow_dispatch` and `pnpm run check:sheetjs`, and the gitleaks step by CI on each PR.

## Out of scope

- Upgrading SheetJS: the issue starts it, a person does it.
- The SBOM, Scorecard and `pnpm audit` (`docs/workflows.md`, `docs/quality/README.md`).
- Other packages with known advisories and the `overrides` for them (`docs/quality/README.md`).
- The shared gitleaks action itself (jan-ru/.github ADR-0002).
- The NYU data check (`check-data.yml`).

## Behaviour

Each statement cites the Vitest tests that prove it (jan-ru/control-tower ADR-0016), as `file::describe::test`.

- The installed SheetJS version is read from the CDN tarball URL in `package.json`.
  `src/lib/sheetjs.test.ts::installedVersion::reads the version from the CDN tarball URL in package.json`
- A dependency that is not a CDN tarball URL, such as an npm range, has no installed version, so the check fails
  instead of guessing.
  `src/lib/sheetjs.test.ts::installedVersion::gives undefined for anything else, such as an npm range`
- The newest release is the highest `vX.Y.Z` tag, compared number by number and whatever the order.
  `src/lib/sheetjs.test.ts::newestTag::picks the highest release, whatever the order, comparing numerically`
- Pre-release tags and malformed entries are not releases.
  `src/lib/sheetjs.test.ts::newestTag::skips pre-releases and malformed entries`
- A tags response that is not a list of tags, or is empty, gives no newest release.
  `src/lib/sheetjs.test.ts::newestTag::gives undefined when the response is not a list of tags`
- An advisory is reduced to its id, severity and link.
  `src/lib/sheetjs.test.ts::advisories::keeps the id, severity and link`
- A missing severity reads as unknown, and an entry without an id or link is dropped.
  `src/lib/sheetjs.test.ts::advisories::marks a missing severity as unknown and skips entries without an id or link`
- An advisory response that is not a list is an error, not "no advisories".
  `src/lib/sheetjs.test.ts::advisories::gives undefined when the response is not a list`
- Nothing is due when the newest release is installed and no advisory affects it.
  `src/lib/sheetjs.test.ts::sheetjsReport::needs nothing when the newest release is installed and has no advisories`
- A newer release makes the check ask for an upgrade, with the upgrade steps in the issue.
  `src/lib/sheetjs.test.ts::sheetjsReport::asks for an upgrade when a newer release is out`
- An advisory against the installed version makes the check ask for a review and links the advisory.
  `src/lib/sheetjs.test.ts::sheetjsReport::asks for a review when an advisory affects the installed version, and links it`
- An older newest tag is not a newer release.
  `src/lib/sheetjs.test.ts::sheetjsReport::does not call an older tag newer`
- The Node line is an even major, the same in `.nvmrc`, `@types/node` and every CI workflow.
  `src/lib/node-pin.test.ts::Node LTS pin::is an even-numbered major, because only those become LTS`
  `src/lib/node-pin.test.ts::Node LTS pin::is the same major in .nvmrc and in @types/node`
  `src/lib/node-pin.test.ts::Node LTS pin::is the same major in every CI workflow`
- Dependabot is told to skip `@types/node` major bumps.
  `src/lib/node-pin.test.ts::Node LTS pin::keeps Dependabot from proposing a newer @types/node major`
- Dependabot also skips TypeScript major bumps, until svelte-check lists TypeScript 7 as a peer.
  `src/lib/sheetjs-workflow.test.ts::supply-chain settings::keep Dependabot from proposing a TypeScript major while svelte-check does not list TypeScript 7 as a peer`
- The monthly workflow opens an issue titled `ISSUE_TITLE`, or comments on the open one, only when `needed` is true; it
  fails the run when a source cannot be read.
  `src/lib/sheetjs-workflow.test.ts::the monthly SheetJS check::says an issue is needed, with its title, only when there is something to do`
  `src/lib/sheetjs-workflow.test.ts::the monthly SheetJS check::opens an issue with that title, or comments on the one still open`
  `src/lib/sheetjs-workflow.test.ts::the monthly SheetJS check::fails the run when a source cannot be read`
- The lockfile pins the tarball's `integrity` hash, so `pnpm install --frozen-lockfile` refuses a changed download.
  `src/lib/sheetjs-workflow.test.ts::supply-chain settings::pin the SheetJS tarball by its integrity hash in the lockfile, and install with --frozen-lockfile`
- Every pull request's added commits are scanned by gitleaks with `.gitleaks.toml`, and any finding fails `test`.
  `src/lib/sheetjs-workflow.test.ts::supply-chain settings::scan every pull request's added commits with gitleaks in the static job, which test needs`
- Each allowlist in `.gitleaks.toml` carries a `description` that says why its matches are not secrets.
  `src/lib/sheetjs-workflow.test.ts::supply-chain settings::give every gitleaks allowlist a description of why its matches are not secrets`
