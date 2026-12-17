---
status: Accepted
date: 2026-12-17
decision-makers: Jan-Ru Muller (sole maintainer)
---
# ADR-020: The Horizon token files come from jan-ru/design-tokens, pinned by git tag

- **Proposed:** 2026-12-17, for finance-tools #2213 (step 4; its ADR-140 moved finance-tools' TUI themes the same way).
- **Accepted:** 2026-12-17, by the owner, after the merge of #278.
- **Component:** `package.json` (`@jan-ru/design-tokens`), `src/lib/tokens-source.ts`, `scripts/build-tokens.ts`,
  `src/lib/styles/generated/`, `NOTICE`

## Context

The SAP Horizon theme reaches this app as four Figma "Export modes" files, one per theme. Until now they were copied
into `design/horizon/` here, and `pnpm run build:tokens` turned them into the stylesheets in
`src/lib/styles/generated/`. finance-tools needs the same files for its terminal themes, and a second copy in a second
repository would drift from the first: nothing would tell either repository that the other had re-exported.

jan-ru/design-tokens now holds the exports and releases them by git tag. Its v0.1.1 ships
`design_tokens/horizon/<slug>.tokens.json` for the four themes, byte for byte the files that were in `design/horizon/`,
with a `NOTICE` for SAP's CC BY 4.0 licence. Its `package.json` is `@jan-ru/design-tokens`, private, so it is not on
the npm registry.

## Decision

The token exports live in jan-ru/design-tokens. This repository depends on it as a dev dependency pinned by git tag
(`github:jan-ru/design-tokens#v0.1.1`, the commit fixed in `pnpm-lock.yaml`) and keeps only the generated CSS.
`tokenFile(slug)` in `src/lib/tokens-source.ts` is the one place that finds a theme's file in the installed package;
`build:tokens` and `tokens-data.test.ts` both use it. A test fails when the tag in `package.json` and the installed
package's version disagree. `NOTICE` credits SAP for the derived stylesheets.

Ruled out:
- **Keep the copy in `design/horizon/`:** two repositories with two copies of the same exports drift.
- **The npm registry:** nothing is published there, and the package is private.
- **A git submodule:** a second checkout step everywhere (CI, Vercel, every worktree) for four JSON files, where the
  package manager already fetches a tagged tarball and records its commit in the lockfile.

## Consequences

- A re-export from Figma is a release of jan-ru/design-tokens, then a pull request here that bumps the tag in
  `package.json`, runs `pnpm install` and `pnpm run build:tokens`, and commits the lockfile and the regenerated CSS.
- The served CSS is the committed generated files, so the build and the deployed app do not read the package;
  only `build:tokens` and the tests do.
- `pnpm install` fetches the exports, so any clone can run `build:tokens`. ADR-010's consequence that the public copy
  could not run it, because `design/horizon/` was left out of the snapshot, no longer describes anything: ADR-011
  ended the snapshots, and the folder is gone.
- Dependabot is not relied on for a git tag dependency; a new design-tokens release is bumped by hand, in the same
  pull request as the regenerated CSS.
- `NOTICE` names SAP, the licence and the changes (conversion to CSS custom properties). `package.json`'s `license`
  stays `MIT`, for the code.
