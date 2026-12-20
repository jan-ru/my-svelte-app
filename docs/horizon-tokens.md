# Horizon tokens

The design tokens come from the SAP Horizon theme in Figma ("SAP Fiori for Web UI Kit (Community)"). Figma exports each theme as a W3C design-tokens file; a script turns those into CSS custom properties.

## Regenerating after a Figma change

The exports are not kept in this repository. They live in [jan-ru/design-tokens](https://github.com/jan-ru/design-tokens), which releases them by git tag, and this app installs a tagged release as the dev dependency `@jan-ru/design-tokens` (ADR-020). `tokenFile(slug)` in `src/lib/tokens-source.ts` finds a theme's file, `design_tokens/horizon/<slug>.tokens.json`, in the installed package.

1. In design-tokens: in Figma, open the Horizon variables, choose **Export modes**, download `Horizon.zip` (four files: Morning Horizon, Evening Horizon, High Contrast White, High Contrast Black), replace its four `design_tokens/horizon/*.tokens.json` files, and release a new tag there, as its README says.
2. Here: change the tag in `package.json` (`"@jan-ru/design-tokens": "github:jan-ru/design-tokens#vX.Y.Z"`) and run `pnpm install`. `tokens-source.test.ts` fails while the tag and the installed version disagree.
3. Run `pnpm run build:tokens`, then `pnpm test`. Commit `package.json`, `pnpm-lock.yaml` and `src/lib/styles/generated/*.css` together. Never edit the CSS by hand; the sync test in `src/lib/tokens-data.test.ts` fails if it differs from what the script writes.

The generated CSS is derived from SAP's tokens under CC BY 4.0; `NOTICE` at the root gives the credit.

If the build says `--surface-card was #ffffff, but --sapGroup_ContentBackground is now …`, Figma changed a value that an existing name relies on. Decide whether the page should follow Figma (update `was` in `ALIASES`, in `src/lib/tokens-tables.ts`) or keep its colour (remove the alias and put the old value back in `tokens.css`).

## What is written

- One stylesheet per theme in `src/lib/styles/generated/`. Morning uses `:root`; the others use `:root[data-theme='…']`. Only Morning, `aliases.css` and `grid.css` are imported (in `src/routes/+layout.svelte`).
- Only the groups in `GROUPS` (`src/lib/tokens-tables.ts`) are written; add a group there. String tokens (font-style labels) are skipped.
- Names: a key starting with `sap` becomes `--<key>`; any other token becomes `--hz-<path>`, for example `--hz-Container-Spacing-Tiny`. Figma's own `codeSyntax` names are not used because some are corrupt.
- Aliases in the export (`{Shadow.sapContent_ShadowColor}`) are written as the literal value.
- `aliases.css` points 22 existing names at Horizon tokens (`ALIASES`), and the build checks each has exactly the value it had before: the semantic colours (`--color-primary`, `--surface-card`, `--text-on-primary`, ...), the palette names with an exact Morning match (`--white`, `--ink`, `--blue-60`, `--blue-70`, `--grey-02`, `-03`, `-04`, `-07`) and four spacing steps (`--space-2`, `-4`, `-8` and `-12`, which are Horizon's 8, 16, 32 and 48px).
- `aliases.css` also holds the names that adopt Horizon on purpose and so change how the app looks (`ADOPTED` in `src/lib/tokens-tables.ts`; nothing checks an old value for these):
  - `--shadow-1` to `--shadow-4` are Horizon's `Shadow0` to `Shadow3`, `--border-focus` is `sapContent_FocusColor` (#0032a5 instead of #0070f2) and `--focus-ring` is `sapContent_FocusWidth` (2px instead of 3px).
  - The status colours (#108) take Horizon's status tokens by role: `--positive`/`--negative` the text colours (`sapPositiveTextColor`, `sapNegativeTextColor`), `--positive-bg`, `--negative-bg`, `--critical-bg` and `--information-bg` the backgrounds (`sapSuccessBackground`, `sapErrorBackground`, `sapWarningBackground`, `sapInformationBackground`), and the `-border` names the message strip's borders (`sapMessage_*BorderColor`).
  - The palette steps with no exact match (#108) take the nearest token in the same role: `--blue-05` `sapButton_Selected_Background`, `--blue-10` `sapButton_Information_Hover_Background`, `--blue-90` `sapShell_SubBrand_TextColor` (the pressed primary button; Horizon's own pressed emphasized button turns white), `--grey-01` `sapBackgroundColor` (the page, now the same as the group background), `--grey-05` `sapButton_BorderColor`, `--grey-08` `sapShell_TextColor` (the brand text in the header). `--blue-40` was unused and is gone.
- `tokens-data.test.ts` checks that no aliased or adopted name is also declared in `tokens.css`, and that every `var(--…)` the styles and components read is defined.
- The shell bar's shadow is also atoms (`Shell_Shadow_X_1` ... `Shell_ShadowColor_2` in the Shell group); `shellShadowDeclarations` writes them as `--sapShell_Shadow` in every theme. The header in `+layout.svelte` uses it with `--sapShell_BorderColor` and `--sapShell_InteractiveTextColor`; `--shell-header-height` is `2.75rem`.
- Shadows are not tokens in the export: each is a set of atoms (position, blur, spread and colour for two layers). `shadowDeclarations` puts them together as `--sapContent_Shadow0` to `--sapContent_Shadow3` in every theme.
- The token's type decides the format. A number token is written in `px` (zero as `0`), but numbers in Container/Spacing (the space, gap and padding tokens, not the breakpoints) are written in `rem`, 16px to the rem, like our own spacing, so they follow the browser's font size. A number whose key ends in `Opacity` is written as a number from 0 to 1. A colour token is always written as a colour, even when its key ends in `Opacity`: `--sapBlockLayer_Opacity` is `rgb(0 0 0 / 0.2)`, so `opacity: var(--sapBlockLayer_Opacity)` would be invalid; use it as a colour.

## Grid

Figma does not export layout guides, so the grid is not in the token files. `GRID` in `src/lib/tokens-tables.ts` holds the values read by hand from the Grid page of the kit (S (Application): 4 columns, 16px margin, 8px gutter; M: 8, 32, 16; L: 12, 32, 16; XL: 16, 48, 16). "Grid: S (Home)" (8px margin) is not used. If the kit's layout guides change, re-read them in Figma (Layout guide styles, the properties icon of each) and update `GRID`.

`pnpm run build:tokens` writes `generated/grid.css`: `--hz-grid-columns`, `--hz-grid-margin` and `--hz-grid-gutter` (rem), the same in every theme, overridden from the breakpoints `--sapBreakpoint_M_Min`, `_L_Min`, `_XL_Min` (written out as px, since a media query cannot read a custom property). `src/lib/styles/grid.css` is hand-written: `.grid` (a CSS grid on those properties, children full width by default), `.grid-page` (centred, side margin from the grid, `max-width: 80rem`) and the span classes `.span-1`..`.span-4`, `.span-m-1`..`.span-m-8`, `.span-l-1`..`.span-l-12`, `.span-xl-1`..`.span-xl-16` (a class applies from its breakpoint upward). For example `class="span-4 span-m-8 span-l-6"` is the full width on a phone, 8 of 8 columns on M, and half on L. `grid-css.test.ts` checks the breakpoints and the span classes. Home uses it, and so does `SideLayout` (#108), the frame of About, the Explore pages, `/financials` and the valuation page; `/settings` and `/login` use `.grid-page` for the container (the login form is capped at 32rem inside it): the menu spans 2 of 8 columns on M, 2 of 12 on L and 3 of 16 on XL, and sits above the content on a phone. Its spans are tested in `site-views.test.ts`, and the e2e smoke test checks the menu stacks on a phone and sits beside the page from M.

## Not yet on Horizon

These names keep their own value in `src/lib/styles/tokens.css`, because no Horizon token has their role: `--blue-80` (the primary hover and active text; decided in #263 to stay as it is, since Horizon's pressed emphasized button turns white and no other token has this role), `--grey-06` (disabled text; Horizon dims disabled controls with opacity instead), `--grey-09` and `--neutral-status` (unused). `--text-primary` reads `--ink`, which is `sapNeutralTextColor` (#1d2d3e), not `sapTextColor` (#131E29 in Morning).

## Charts

- The series colours are tokens, `--chart-1` to `--chart-4` in `tokens.css` (Okabe-Ito, colour-blind safe, not Horizon's chart palette); `PALETTE` in `chart.ts` holds `var(--chart-n)`. Components set them as CSS properties (`style:fill`, `style:stroke`), because SVG presentation attributes do not reliably resolve `var()`.
- The treemap's structure reads tokens in its `<style>`: `--chart-fill` (the default tile fill), `--chart-tile-border` and `--chart-label`. No hex colour is left in `Treemap.svelte`.
- The data fills stay fixed colours in `size.ts` and `size/bands.ts` (sectors, regions, the "more" tile). Their label colour and their lighter tile tints are computed from the hex value, which a CSS variable cannot give. Whether sectors should change colour per theme at all is open; it belongs with the theme switcher.

## Before switching on another theme

Do not import `evening.css` or a high-contrast file yet. The palette names components read now follow Horizon, but the theme switcher itself (where it sits, how it is stored without changing the cached public pages) and the data fills above are still to do, in a later pull request.
