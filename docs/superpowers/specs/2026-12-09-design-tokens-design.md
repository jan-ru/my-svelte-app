# The Horizon theme's tokens and grid, from the Figma exports

Paths: `design/horizon/`, `scripts/build-tokens.ts`, `src/lib/tokens-build.ts`, `src/lib/tokens-tables.ts`,
`src/lib/styles/` (with `generated/`), `src/lib/grid-css.test.ts`

- **Date:** 2026-12-09
- **Status:** written after the fact; describes the code as it is at release 2026.12.09
- **Issues:** #104 (tokens from the exports), #105 (shadows and spacing), #106 (grid helper, Home on the grid), #113
  (focus colour and width), #114 (shell tokens), #119 (data tables split out of the build), #108 (follow-ups: grid,
  palette, status colours, chart tokens; its remaining part is not described here), #234 (the pull request for #108)
- **Decision record:** none; this spec replaces `2026-11-11-horizon-tokens-design.md` and
  `2026-11-11-horizon-grid-design.md` as the description of what is built. How to regenerate: `docs/horizon-tokens.md`.

## Goal

Take the SAP Horizon theme from Figma, as four exported token files, and turn it into CSS custom properties by a
script, so that no Horizon value is typed by hand. Let the existing names the pages use read those properties, and give
pages a column grid from Horizon's layout guides.

## Decisions

| Question | Decision |
|---|---|
| Source of truth | The four files in `design/horizon/` (`morning`, `evening`, `high-contrast-white`, `high-contrast-black`, each `<slug>.tokens.json`), copied from Figma's "Export modes". |
| How they become CSS | `pnpm run build:tokens` (`node scripts/build-tokens.ts`, no network) writes `src/lib/styles/generated/*.css`. The script only reads and writes files; the logic is pure in `src/lib/tokens-build.ts`. |
| Generated files | Never edited by hand. `tokens-data.test.ts` fails if a file differs from what the script writes. `design/` and `generated/` are in `.prettierignore`. |
| Which tokens | Only the top-level groups in `GROUPS` (`tokens-tables.ts`). String tokens (Figma font-style labels) are skipped. |
| Names | A key starting with `sap` becomes `--<key>`; any other token becomes `--hz-<path>`. Figma's `codeSyntax` is not used, because some values are corrupt. |
| Which themes are loaded | Only Morning, `aliases.css` and `grid.css` (imported in `src/routes/+layout.svelte`). Evening and the two high-contrast files are generated but not imported. |
| Existing names | `ALIASES`: a name whose old value equals a Horizon Morning token exactly. `ADOPTED`: a name that takes Horizon's value on purpose and so changes the look. |
| Layout grid | Not in the exports. `GRID` in `tokens-tables.ts` was read by hand from the Grid page of the Figma kit. |
| Grid helper | `src/lib/styles/grid.css` is hand-written; `generated/grid.css` is generated. |

## The exports (`design/horizon/`)

- Each file is a W3C design-tokens file with 1141 tokens (colour, number and string). The same 1141 are in all four.
- A colour is an object with `hex` and `alpha`; a number has no unit; an alias is a string holding a dotted path such as
  `{Shadow.sapContent_ShadowColor}`.
- `THEMES` lists the four themes with their file slug, their name and the CSS selector: `:root` for Morning,
  `:root[data-theme='<slug>']` for the others.
- The files are plain JSON, so the TypeScript-only rule is not affected. They are not in the public snapshot
  (ADR-010), so `build:tokens` cannot run there.

## The build (`tokens-build.ts`, `scripts/build-tokens.ts`)

- `flattenTokens` lists every token with its path, in file order, and skips keys starting with `$`.
- `resolveValue` follows an alias to a literal, so a generated file never refers to a token it did not write. A missing
  target, or a chain of more than 10, throws.
- `formatColor` writes `#rrggbb` in lowercase, or `rgb(r g b / a)` when alpha is below 1. A hex that is not `#rrggbb`
  throws.
- `formatNumber` writes `px`, a bare `0` for zero, and for a key ending in `Opacity` a number from 0 to 1. A number
  under `Container/Spacing` (not a breakpoint) is written in `rem`, 16px to the rem, so it follows the browser font
  size. A colour token is always written as a colour, even if its key ends in `Opacity` (`--sapBlockLayer_Opacity` is
  `rgb(0 0 0 / 0.2)`).
- `declarations` keeps the tokens of the listed groups and throws when two would write the same name.
- `shadowDeclarations` composes `--sapContent_Shadow0` to `--sapContent_Shadow3` from the shadow atoms (X, Y, blur,
  spread and colour for two layers). `shellShadowDeclarations` composes `--sapShell_Shadow` from the two layers in the
  Shell group, and writes nothing when the export has none. A missing atom throws and names it. `themeDeclarations`
  puts the groups and both shadows together and rejects a clash.
- `buildThemeCss` writes one stylesheet per theme: a "generated, do not edit" header, the selector, one declaration per
  token, the composed shadows last.
- `buildAll` returns six files: the four themes, `aliases.css` and `grid.css`. It throws when a theme's export is
  missing. The script writes each to `src/lib/styles/generated/` and prints its size.

## Aliases and adopted names (`tokens-tables.ts`, `aliases.css`)

- `ALIASES` has 22 entries, each `{ name, token, was }`. `buildAliasCss` writes `name: var(--token)` and throws if
  Horizon Morning's value is not `was` (lowercase hex, or rem for spacing), or if the token is not written. A Figma
  change that moves such a value therefore fails the build, and a person decides: follow Figma (change `was`) or keep
  the colour (remove the alias and put the value back in `tokens.css`).
  - Semantic colours: `--color-primary`, `--text-secondary`, `--surface-group`, `--surface-card`, `--surface-hover`,
    `--surface-shell`, `--border-subtle`, `--critical`, `--information`, `--text-on-primary`.
  - Palette names with an exact Morning match: `--white`, `--ink`, `--blue-60`, `--blue-70`, `--grey-02`, `--grey-03`,
    `--grey-04`, `--grey-07`.
  - Four spacing steps that equal Horizon's: `--space-2`, `--space-4`, `--space-8`, `--space-12` (8, 16, 32 and 48px).
    The 4px, 12px and 24px steps have no Horizon step and stay in `tokens.css`.
- `ADOPTED` has 22 entries, each `{ name, token }`, written after the aliases under a comment that their look changes.
  Nothing checks an old value; the build only checks that the token is written.
  - `--shadow-1` to `--shadow-4` are Horizon's `Shadow0` to `Shadow3`; `--border-focus` and `--focus-ring` are the focus
    colour and width.
  - The status colours by role (text, background, border of positive, negative, critical and information).
  - The palette steps with no exact match, by nearest role: `--blue-05`, `--blue-10`, `--blue-90`, `--grey-01`,
    `--grey-05`, `--grey-08`.
- A name in either table must not also be declared in `tokens.css`, where it would shadow the alias.
- Names that keep their own value in `tokens.css` because no Horizon token has the role: `--blue-80`, `--grey-06`,
  `--grey-09`, `--neutral-status`. `--text-primary` reads `--ink`, which is `sapNeutralTextColor`, not `sapTextColor`.
- Also in `tokens.css`: the series colours `--chart-1` to `--chart-4` (Okabe-Ito, not Horizon's chart palette), the
  treemap's `--chart-fill`, `--chart-tile-border` and `--chart-label`, and `--shell-header-height` (`2.75rem`).

## The layout grid

- `GRID` has four rows (S, M, L, XL) of `{ size, columns, margin, gutter }`, with margin and gutter in px: S 4, 16, 8;
  M 8, 32, 16; L 12, 32, 16; XL 16, 48, 16. They are from "Grid: S (Application)", M, L and XL. "Grid: S (Home)" (8px
  margin) is not used. If the kit's layout guides change, they are re-read in Figma by hand and `GRID` is edited.
- `buildGridCss(GRID, morning)` writes `generated/grid.css`: `--hz-grid-columns`, `--hz-grid-margin` and
  `--hz-grid-gutter` on `:root` for S (margin and gutter in rem), then one `@media (min-width: Npx)` block per larger
  size. N comes from `--sapBreakpoint_M_Min`, `_L_Min` and `_XL_Min` in the Morning output (600, 1024, 1440), written
  as px because a media query cannot read a custom property. A breakpoint that is missing, not in px, or not increasing
  throws. The file is the same in every theme.
- `src/lib/styles/grid.css` is the helper, imported after `generated/grid.css`:
  - `.grid` is a CSS grid on the three properties; every direct child spans the full row unless it has a span class
    (the `.grid > *` rule comes first, so a span class of the same specificity wins).
  - `.grid-page` is centred, takes its side padding from `--hz-grid-margin`, and is capped at `80rem`.
  - Span classes: `.span-1` to `.span-4` always, `.span-m-1` to `.span-m-8` from 600px, `.span-l-1` to `.span-l-12`
    from 1024px, `.span-xl-1` to `.span-xl-16` from 1440px. A larger breakpoint's class comes later, so it wins.
    `class="span-4 span-m-8 span-l-6"` is the full row on a phone, 8 of 8 on M and half on L.
- Where it is used: Home (the pickers and the chart panels, in `PanelGrid`) and `SideLayout`, the frame of About, the
  Explore pages, `/financials`, Valuation and Client (menu `span-4 span-m-2 span-l-2 span-xl-3`, content
  `span-4 span-m-6 span-l-10 span-xl-13`, so the menu stacks above the content on a phone).

## Where the code moved away from the two older specs

- **File.** `GRID`, the groups, the aliases and the themes are in `tokens-tables.ts`, not `tokens-build.ts` (#119).
- **Aliases.** The first spec named nine. There are 22 aliases and a second table, `ADOPTED`, which the first spec did
  not have. It also said names with no exact match stay hand-written; the status colours and six palette steps now
  adopt Horizon's value and change the look (#108).
- **Units.** The first spec wrote every number in `px` and kept spacing hand-written. `Container/Spacing` is now in
  `rem`, and four `--space-*` names are aliases.
- **Shadows.** The first spec did not cover them. Shadows are atoms in the export, so they are composed (`shadowDeclarations`,
  `shellShadowDeclarations`).
- **Grid.** The first grid spec held the five Figma rows and put `GRID` in `tokens-build.ts`; the code holds four rows
  (S (Home) is dropped). It said `tokens-data.test.ts` would check the media-query pixels; the build now takes them
  from the Morning output and throws on a bad one, and `grid-css.test.ts` checks the helper's own breakpoints. It said
  other pages and `SideLayout` stay as they are; `SideLayout` is now on the grid.
- **Chart colours.** The first spec's Phase 2 level 1 is done as `--chart-*` tokens in `tokens.css`; the data fills
  (sectors, regions) stay fixed colours in `size.ts` and `size/bands.ts`.
- **Commands.** `pnpm run`, not `npm run`.

## Testing

- `src/lib/tokens-build.test.ts`: the pure functions on small fixtures, as above.
- `src/lib/tokens-data.test.ts`: the real exports (1141 tokens, the same names in every theme), that every aliased or
  adopted token exists, that no such name is in `tokens.css`, that every `var(--...)` the styles and components read is
  defined, and that the generated files equal what `buildAll` returns.
- `src/lib/grid-css.test.ts`: the helper's breakpoints and span classes against `GRID` and the Morning breakpoints.
- `src/lib/components/site-views.test.ts`: the spans on `PanelGrid` and `SideLayout`.
- `e2e/smoke.spec.ts`: the Home pickers have 4, 8, 12 and 16 tracks at 400, 800, 1200 and 1600px wide, and the side
  menu stacks on a phone.

## Out of scope

- The theme switcher (where it sits, how it is stored without changing the cached public pages), and so importing
  `evening.css` or a high-contrast file. Not done: `--blue-80` and `--grey-06` still have fixed values, and the data
  fills do not follow a theme.
- Themed data fills for sectors and regions, and computed label contrast.
- The remaining layout grid and colour work in #108.
- Moving the 4px, 12px and 24px spacing steps, or the radius scale, onto Horizon.

## Behaviour

Each statement cites the Vitest tests that prove it (jan-ru/control-tower ADR-0016), as `file::describe::test`.

- All four exports hold the same 1141 tokens and write the same custom property names, so a theme switch would change
  values and never names.
  `src/lib/tokens-data.test.ts::the Figma exports::hold the same 1141 tokens in all four themes`
  `src/lib/tokens-data.test.ts::the Figma exports::write the same custom properties in every theme, so a theme switch changes values and never names`
- A token is listed with its path in file order, `$` metadata is skipped, and a SAP key is kept as the name while any
  other token is named from its path, without characters a custom property cannot hold.
  `src/lib/tokens-build.test.ts::flattenTokens::lists every token in order and skips the $-prefixed metadata`
  `src/lib/tokens-build.test.ts::cssName::uses the key for SAP tokens and the path for the rest`
  `src/lib/tokens-build.test.ts::cssName::drops spaces and other characters a custom property name cannot hold`
- An alias is written as its literal value; an alias to nothing, or a loop, throws.
  `src/lib/tokens-build.test.ts::resolveValue::follows an alias to the literal`
  `src/lib/tokens-build.test.ts::resolveValue::throws when an alias points at nothing`
  `src/lib/tokens-build.test.ts::resolveValue::throws on an alias loop instead of spinning`
- A colour is lowercase hex, or `rgb()` with a rounded alpha when translucent, and a hex it cannot read throws.
  `src/lib/tokens-build.test.ts::formatColor::writes an opaque colour as lowercase hex`
  `src/lib/tokens-build.test.ts::formatColor::writes a translucent colour as rgb() with a rounded alpha`
  `src/lib/tokens-build.test.ts::formatColor::refuses a hex it cannot read`
- A number is `px`, a bare `0` for zero, and a 0 to 1 scale for opacity; Container/Spacing is `rem` but breakpoints and
  other Container numbers stay `px`.
  `src/lib/tokens-build.test.ts::formatNumber::uses px, a bare 0, and a 0 to 1 scale for opacity`
  `src/lib/tokens-build.test.ts::formatNumber::can write rem, 16px to the rem, so spacing follows the browser font size`
  `src/lib/tokens-build.test.ts::spacing units::writes Container/Spacing in rem, but not breakpoints or other Container numbers`
- Only the listed groups are written, strings are skipped, a colour or number token that does not resolve to one throws,
  and two tokens that would write the same name throw.
  `src/lib/tokens-build.test.ts::declarations::keeps only the listed groups, in file order, without strings`
  `src/lib/tokens-build.test.ts::declarations::throws when two tokens would write the same custom property`
  `src/lib/tokens-build.test.ts::formatValue::throws when a colour resolves to something that is not a colour`
  `src/lib/tokens-build.test.ts::formatValue::throws when a number resolves to something that is not a number`
- The four shadows are composed from their two layers of atoms and written in every theme, a missing atom throws and
  names it, and a composed name may not clash with a grouped token.
  `src/lib/tokens-build.test.ts::shadowDeclarations::composes the four Horizon shadows from their two layers of atoms`
  `src/lib/tokens-build.test.ts::shadowDeclarations::throws when an atom is missing, naming it`
  `src/lib/tokens-build.test.ts::shadowDeclarations::are part of a theme next to the grouped tokens, and may not clash with them`
  `src/lib/tokens-data.test.ts::the Figma exports::write the four composed shadows in every theme`
- The shell shadow is composed from its two layers, written in every theme, nothing is written when the export has no
  shell shadow, and a missing atom throws.
  `src/lib/tokens-build.test.ts::shellShadowDeclarations::composes --sapShell_Shadow from its two layers`
  `src/lib/tokens-build.test.ts::shellShadowDeclarations::writes nothing when the export has no shell shadow`
  `src/lib/tokens-build.test.ts::shellShadowDeclarations::throws when an atom is missing, naming it`
  `src/lib/tokens-data.test.ts::the Figma exports::write the composed shell shadow in every theme`
- A theme stylesheet has the header, the theme's selector and one declaration per token, with the composed shadows
  last, and the Morning file writes spacing in rem and breakpoints in px.
  `src/lib/tokens-build.test.ts::buildThemeCss::writes a header and one rule with a declaration per token, the composed shadows last`
  `src/lib/tokens-build.test.ts::buildThemeCss::uses the theme selector`
  `src/lib/tokens-data.test.ts::the Morning stylesheet::writes Horizon spacing in rem, so it follows the browser font size, and breakpoints in px`
- The files in `src/lib/styles/generated/` are exactly what the script writes from the committed exports, and
  `buildAll` throws when a theme's export is missing.
  `src/lib/tokens-data.test.ts::the generated stylesheets::are exactly what the script writes from the committed exports`
  `src/lib/tokens-build.test.ts::buildAll::throws when a theme file is missing`
- An alias is written as a `var()` only while Horizon Morning still has the value the name had; a changed value or a
  token that is not written fails the build.
  `src/lib/tokens-build.test.ts::buildAliasCss::writes var() references for names whose value still matches`
  `src/lib/tokens-build.test.ts::buildAliasCss::throws when the Horizon value no longer equals the old one`
  `src/lib/tokens-build.test.ts::buildAliasCss::throws when the Horizon token is not written at all`
- `ALIASES` names each property once, and includes the four spacing steps that equal Horizon exactly, as rem.
  `src/lib/tokens-build.test.ts::ALIASES::names each custom property once, and writes each as a var() of a different property`
  `src/lib/tokens-build.test.ts::ALIASES::include the four spacing steps that equal Horizon exactly, as rem`
- An adopted name is written without an old value to check, and fails the build only when its Horizon token is not
  written; `ADOPTED` is the list of shadows, focus, status colours and palette steps.
  `src/lib/tokens-build.test.ts::buildAliasCss with adopted names::writes adopted names too, which keep no old value because they are meant to change`
  `src/lib/tokens-build.test.ts::buildAliasCss with adopted names::throws when the Horizon token of an adopted name is not written`
  `src/lib/tokens-build.test.ts::ADOPTED::moves the shadows, the focus ring, the status colours and the remaining palette steps onto Horizon`
- Every Horizon token that a name is aliased to or adopts exists in the Morning output, and no such name is also
  declared in `tokens.css`.
  `src/lib/tokens-data.test.ts::the Figma exports::contain every Horizon token an existing name is aliased to or adopts`
  `src/lib/tokens-data.test.ts::the Figma exports::leave no aliased or adopted name declared in tokens.css too, where it would shadow the alias`
- Every custom property that the styles and components read is defined in `tokens.css`, the helper or a generated file.
  `src/lib/tokens-data.test.ts::the Figma exports::define every custom property the components and styles read`
- `GRID` holds the four layout-guide sizes read from Figma.
  `src/lib/tokens-build.test.ts::GRID::holds the four Horizon layout-guide sizes read from Figma`
- The grid stylesheet has the smallest size as the default on `:root` in rem, overrides the three properties at each
  larger breakpoint smallest first, switches at the real Horizon breakpoints, and throws on a missing, non-px or
  non-increasing breakpoint or on no size.
  `src/lib/tokens-build.test.ts::buildGridCss::writes the smallest size as the default on :root, in rem`
  `src/lib/tokens-build.test.ts::buildGridCss::overrides the three properties at each larger breakpoint, smallest first`
  `src/lib/tokens-build.test.ts::buildGridCss::throws when a breakpoint token is missing, not in px, or not increasing`
  `src/lib/tokens-build.test.ts::buildGridCss::throws when there is no size`
  `src/lib/tokens-data.test.ts::the grid stylesheet::switches at the real Horizon breakpoints`
- The helper's media queries use the same breakpoints as the Horizon tokens, and it has a span class for every column
  of every size and none beyond it.
  `src/lib/grid-css.test.ts::the grid helper stylesheet::writes the same breakpoints as the Horizon tokens`
  `src/lib/grid-css.test.ts::the grid helper stylesheet::has a span class for every column of every size`
- `.grid` lays out on the three grid properties with a column gap, its full-width default comes before the span
  classes so a span class wins, and `.grid-page` is capped at 80rem with the grid margin as side padding.
  `src/lib/grid-css.test.ts::the grid helper stylesheet::lays .grid out on the three grid properties, with a gutter between columns`
  `src/lib/grid-css.test.ts::the grid helper stylesheet::puts the full-width default before the span classes so that a span class wins`
  `src/lib/grid-css.test.ts::the grid helper stylesheet::caps the page container at 80rem and reads the grid margin`
- Home's chart panels span the whole grid on a phone and half of it from L; `SideLayout` stacks the menu and content on
  a phone, puts them side by side from M, and its two spans fill every row at each size.
  `src/lib/components/site-views.test.ts::PanelGrid::puts each panel in a wrapper that spans the whole grid on a phone and half of it from L`
  `src/lib/components/site-views.test.ts::SideLayout::puts the menu and the content on the Horizon grid: stacked on a phone, side by side from M`
  `src/lib/components/site-views.test.ts::SideLayout::fills every row of the grid at each size: the two spans add up to the column count`
- Home's pickers have 4, 8, 12 and 16 columns at 400, 800, 1200 and 1600px wide (also measured in Chromium by
  `e2e/smoke.spec.ts`).
  `src/lib/grid-css.test.ts::where the grid and the themes are used::gives Home's pickers 4, 8, 12 and 16 columns at 400, 800, 1200 and 1600px wide`
- Only Morning, `aliases.css` and `grid.css` are imported by the layout; Evening and the high-contrast stylesheets are
  generated but not loaded.
  `src/lib/grid-css.test.ts::where the grid and the themes are used::loads only Morning, aliases.css and grid.css; Evening and the high-contrast themes are generated but not loaded`
