---
status: Accepted
date: 2026-12-17
decision-makers: Jan-Ru Muller (sole maintainer)
---
# ADR-019: Biome formats the repository, Svelte files through its experimental full support

- **Proposed:** 2026-12-17, in #275.
- **Accepted:** 2026-12-17, by the owner's merge of the pull request for #275.
- **Component:** `biome.json`, the `format` and `format:check` scripts, the format step of `.github/workflows/ci.yml`

## Context

Prettier, with `prettier-plugin-svelte`, has formatted this repository since 2026-11-01 (ADR-007). cap-tools moved to
Biome on 2026-12-17 (cap-tools#347, its ADR-0010), and one formatter across the repositories means one tool to know
and update. Biome formats TypeScript, CSS, JSON and YAML as stable features. Formatting a whole `.svelte` file (markup,
`<script>` and `<style>`) needs `html.experimentalFullSupportEnabled`, which Biome marks experimental: its documentation
warns that some Svelte syntax may not be fully supported yet.

A spike on a copy of `main` (#275) found:
- every file formats;
- 44 `.svelte` files, 7 `.ts` files and `app.html` change;
- every changed component compiles to the same output, apart from whitespace in re-wrapped paragraph text, which the
  browser collapses;
- type check, lint, build and tests pass, apart from one test that compares exact text.

## Decision

Biome 2.6.11, pinned exactly, formats the files Prettier formatted, in Prettier's style, with
`html.experimentalFullSupportEnabled` on. Prettier and `prettier-plugin-svelte` are removed. ESLint stays the linter and
keeps `eslint-config-prettier`, which switches off its formatting rules.

Ruled out:
- **Keep Prettier:** it works, but it is a second formatter beside cap-tools' Biome.
- **Biome for `.ts`, `.css` and `.json` only, Prettier for `.svelte`:** two formatters in one repository, which saves
  no dependency.
- **Wait until Biome's Svelte support is stable:** costs nothing, but every new repository's tooling is decided
  separately in the meantime.

## Consequences

- `prettier` and `prettier-plugin-svelte` leave the install; `@biomejs/biome` joins it.
- The one-time reformat (44 `.svelte` files, 7 `.ts` files, `app.html`) is one commit that `git blame` skips through
  `.git-blame-ignore-revs`.
- **The experimental option is the risk.** A later Biome version may format `.svelte` files differently or fail on a
  syntax. That is why the version is pinned exactly and an update is its own pull request, where the format check
  shows any reformat.
- Some layout differs from Prettier's: inline blocks such as `{#if x}<span>…</span>{/if}` go on their own lines, and
  some arrow functions wrap differently.

## Open challenge

When Biome makes its Svelte support stable and removes the option, the setting goes and this ADR gains a dated
clarification. If a Biome update breaks `.svelte` formatting and no fix follows, returning to Prettier for `.svelte`
files would be a new ADR.
