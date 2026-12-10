# Countries and industries by size (`/countries`, `/industries`)

- **Date:** 2026-12-09
- **Status:** written after the fact; describes the code as it is at release 2026.12.09. The original design is
  `docs/superpowers/specs/2026-10-28-size-flow-design.md`; where the code moved away from it is listed under "Changes
  since the original design".
- **Issues:** #46 (GDP data and size logic), #92 (inflation and real growth), #154 (bands), #201 (wider treemap, region
  colours), #209 (share on the tiles), #253 (Use for client)
- **Decision record:** ADR-002 (the URL is the state), ADR-003 (public pages are ISR-cached, login unlocks), ADR-006
  (typed generated JSON), ADR-017 (Use for client). No ADR of its own; `docs/size.md` is the reference.

## Goal

Show how big countries and industries are as a share of one global total: the number of listed companies, or, for
countries, GDP. A treemap is the main picture, with ranked bars, a data table and, for countries, a table of inflation
and real growth. Anyone can read the default view and zoom through the ranking; filtering is for signed-in people.

## Decisions

| Question | Decision |
|---|---|
| Data | `src/lib/data/companies.json` (NYU Stern, 48,156 companies), `gdp.json` and `macro.json` (World Bank). Nothing is fetched at run time. |
| Measures | Country: companies or GDP. Industry, sector, region: companies only. Percent is always of the global total. |
| State | The URL: `measure`, `country`, `industry`, `sector`, `band`. One canonical order, so the order of choosing does not matter. |
| Anonymous visitors | The default view, cached (ISR). They follow `band` and nothing else. |
| Signed-in visitors | Everything in the query, never cached; the selector, the chips and links on tiles. |
| Drawing | Hand-written SVG with a squarified layout in a pure function. No `d3`. |
| Zooming | One band of the ranking at a time; the smaller items are one grey "more" tile (ADR-002 for the URL, #154). |
| Rates | Inflation and growth are a table per selected country, never tiles, because rates do not add to a world total. |

## The data

- **Companies** (`companies.json`, see `docs/crosswalk.md`): 48,156 companies, 132 countries, 94 industries, 11 sectors.
  Each row has an industry, a country, a region (`groups`) and a sector, by index. Every company counts 1.
- **GDP** (`gdp.json`, `src/lib/gdp.ts`): World Bank `NY.GDP.MKTP.CD`, current US$, the latest value per country, with its
  year; `world` is the `WLD` row and is the denominator. `nyu` maps an NYU country name to an ISO3 code; `unmatched`
  lists the NYU countries with no World Bank counterpart (Taiwan, Jersey, Guernsey, Martinique). `gdpOf` returns null for
  an unmapped country or one the World Bank has no value for (Gibraltar, British Virgin Islands).
- **Name matching** (`src/lib/gdp-match.ts`): an exact name, then `MANUAL_NAMES`. A manual target that is not a World
  Bank name is reported, and two NYU names for one World Bank country are refused. Jersey and Guernsey stay out of the
  table on purpose, because both would map to the Channel Islands and count that GDP twice.
- **Macro** (`macro.json`, `src/lib/macro.ts`): inflation `FP.CPI.TOTL.ZG` and real growth `NY.GDP.MKTP.KD.ZG` per ISO3
  code, the latest five years with a value, counted back from each country's newest value, so a gap shows as fewer
  years.
- **Build** (`scripts/build-gdp.ts`, `pnpm run build:gdp`, needs the network): reads the country list (to drop
  aggregates), the GDP indicator with `mrnev=1`, and the two rates for the last seven calendar years. It writes
  `gdp.json` and `macro.json` and exits with an error when a manual name no longer matches. The JSON is never edited by
  hand; each file has a `*.d.json.ts` that types the import (ADR-006).

## Measures and shares (`src/lib/size/size.ts`)

- `countBy(data, dimension, filter)` counts companies per country, industry, region or sector, restricted by lists of
  countries, industries and sectors. An empty list is no restriction; an unknown name matches nothing.
- `shareOfGlobal(values, selected, total)` gives each selected item its value and its percent of the global total, and
  a "rest of world" item for what is left. The rest is null when nothing is left (the selection is everything). For GDP
  the countries add up to about 99 % of `WLD`, so the rest is never empty.
- `crossCell` is one country and one industry together: the count, its percent of the global total, of the country and of
  the industry, and the link `/companies?country=...&industry=...`. It is null when either name does not exist.
- `dominantSector` gives an industry the sector most of its companies are in (alphabetical on a tie). It is used for
  colour only. A sector filter keeps the companies of that sector, so it can show fewer companies than the industry's
  total.
- Colours: `SECTOR_STRONG` (legend and block headers), `SECTOR_FILLS` (tiles, the strong colour thinned out so the dark
  text keeps 4.5:1), `REGION_STRONG` and `REGION_FILLS` for countries, `COUNTRY_FILL` for the countries of an industry.
- Formatters: `formatCount`, `formatUsd`, `formatUsdCompact` (T, B, M) and `formatPercent` (`<0.1%` for a small share).

## The selection and the URL (`src/lib/size/nav.ts`)

- `SIZE_PARAMS`: `measure`, `country`, `industry`, `sector`, `band`. A repeated parameter selects several, at most
  `MAX_SELECTED` (12) of each, sorted and without duplicates. Unknown names and measures are dropped.
- `measure=gdp` holds only on `/countries` with no industry and no sector selected; otherwise the measure is companies.
- `band` is a whole number from 1 to `MAX_BAND` (50); anything else is 1.
- `sizeHref(page, nav)` writes the canonical URL: facets sorted, `measure` left out when it is companies, `band` left out
  when it is 1. `toggle` adds or removes one value.
- A link that changes a filter or the measure goes back to band 1, because the ranking changes. A link that selects an
  item keeps the band.
- The selector (`SizeSelector.svelte`) is a plain GET form, so it works without JavaScript. `SelectionBar.svelte` shows
  the choices as chips with a clear link. The country list is empty of industries when the measure is GDP.

## Bands and the treemap (`src/lib/size/bands.ts`, `treemap.ts`, `Treemap.svelte`, `BandNav.svelte`)

- The values span about five orders of magnitude, so one treemap cannot show the small items. A band is a run of the
  ranking whose largest item is at most `BAND_RATIO` (25) times its smallest, with at most `BAND_MAX` (30) and at least
  `BAND_MIN` (5) items. A smaller last band joins the one before. `bandRanges` returns them; every value is in exactly
  one band.
- `bandOf` returns the band asked for (clamped to the bands there are), its tiles, and one grey "more" tile (`MORE_ID`, a
  NUL-prefixed id no name can have; `MORE_FILL`) for the items after it, with their true summed value. The last band has
  no "more" tile. An empty list has one empty band.
- `squarify` lays out rectangles with areas proportional to the values and drops zero and negative values. The `pinned`
  item (the "more" tile) gets a strip of its own along the right edge (the bottom for a frame taller than wide), so it
  sits last in the corner and squeezes no other tile. `nest` lays out groups (sectors) by their totals and squarifies the
  items inside each below a header strip; the pinned group goes last.
- `fit` and `wrap` shorten labels to a tile's width. A tile with room shows its value and share next to its name; a
  narrow one shortens that, and a small one shows only the name.
- `Treemap.svelte` draws the SVG, a text summary, and a data table that lists every item of the ranking, whatever the
  band, but not the "more" tile. Tiles link only when the item has an `href`. The "more" tile links to the next band and
  says "Grey: n smaller countries, click to see them." `BandNav.svelte` offers "Larger" and "Smaller" links and the
  ranks shown, and nothing for a single band.
- Countries are coloured by Damodaran region, with a legend of the regions present and their totals, and a note of how
  many countries the tiles hold and what share of the total they add up to. Industries are coloured by sector and drawn
  in sector blocks with the sector as a header; the legend lists each sector with its company count.
- With GDP, a country whose latest value is `STALE_YEARS` (3) or more years older than the newest shows its year after
  its name, and a note lists them. The GDP note names the year range, the source and licence, and the countries with no
  GDP.

## The views (`src/lib/size/view.ts`)

- `countriesView(data, gdp, nav)`: the tiles (every country with a value, largest first), the band, the shares of the
  selected countries (the largest ten when none is selected, `TOP_N`), the industries of the selected countries as a
  second treemap (companies only), the cross cell, the GDP note, the region legend, the coverage and the stale list.
- `industriesView(data, nav)`: the tiles (every industry, coloured by sector), the band, the sector legend, the shares of
  the selected industries (or the largest ten), the countries of the selected industries as a second treemap, and the
  cross cell.
- The cross cell exists only with exactly one country and one industry selected. The Companies link in it is shown to
  everyone who can see the cell, which needs a selection and so the login.
- Bars (`ShareBars.svelte`) show value and percent of the global total with a rest-of-world bar.

## The macro table (`src/lib/macro.ts`, `MacroTable.svelte`)

- Shown on `/countries` when at least one country is selected, one row per country in the order chosen.
- Per rate: the latest value with its year and the average of the latest five years. The average needs at least
  `MACRO_MIN_YEARS` (3) values, else it is absent. A country that is unmapped or has no values shows no rates.
- Rates are shown with one decimal and a real minus sign. The source line names the years shown, the indicators and the
  licence (CC BY 4.0).
- The note says why it is there: real growth plus inflation is roughly nominal growth, a check for the long-term growth in
  a valuation.

## Caching and the anonymous view

- Both routes export `config = isrConfig(process.env.ISR_BYPASS_TOKEN)` and read the query only through
  `pageParams(locals.interactive, url, PUBLIC_SIZE_PARAMS)`. For an anonymous request that leaves `band`. So what is
  cached for a URL never depends on who asked first, and every band is cached on its own.
- `ISR_ALLOW_QUERY` lists every name in `SIZE_PARAMS`, or Vercel drops the parameter for signed-in requests too.
  `PUBLIC_SIZE_PARAMS` (`band`) must be a subset of `SIZE_PARAMS`.
- Anonymous pages show the default view, a `LoginPrompt` in place of the selector, no chips and no link on a tile or in a
  legend, except the "more" tile and the band links. The selector's lists (countries, industries, sectors) are sent only
  to interactive requests, and an anonymous industries page counts industries and sectors from its tiles.
- The loaders set `public, s-maxage=86400, stale-while-revalidate=86400`. Hooks replace it with `private, no-store` for
  an interactive request, or when there is no usable bypass token.
- Both pages are `ACCESS_PAGES` entries, so a signed-in person without the grant sees the anonymous
  view (ADR-015).

## Use for client on `/industries` (ADR-017)

- Shown as a link "Use <industry> for <client>" only when `data.mayUseClient` is true (it reaches the page on an
  interactive request only), exactly one industry is selected, and the tab's `sessionStorage` holds an open client.
- It is set in an `$effect`, so it never appears in server-rendered or cached HTML. Clicking it stores the client with the
  industry set (`useIndustry`) and opens Valuation. `useIndustry` sets `industry`, sets `from=industries` and clears the
  reason `why`.

## Errors

- A bad query never fails the page: `parseSizeNav` drops what it does not know and falls back to companies, no
  selection and band 1. A band number past the last is clamped by `bandOf`.
- A country with no GDP stays in the company counts and is named in the GDP note. A GDP request with an industry or sector
  selected is read as companies.
- Nothing is fetched at run time, so there is no upstream error to handle on these pages. The data is rebuilt by
  `build:gdp`, which stops with an error rather than write a wrong mapping.

## Changes since the original design

The original design is `docs/superpowers/specs/2026-10-28-size-flow-design.md`. The code differs in these ways:

- The modules moved into `src/lib/size/` (`size.ts`, `nav.ts`, `treemap.ts`, plus `bands.ts` and `view.ts`); the design
  named `src/lib/size.ts`, `size-nav.ts` and `size-treemap.ts`.
- Bands, the "more" tile and `BandNav` are new (#154). Anonymous visitors follow `band`; the design had no anonymous
  parameter.
- Countries are coloured by region with a legend, a coverage note and dated GDP years (#201), and tiles show value and
  share (#209). The design had one hue.
- Added after the design: the inflation and growth table (#92), the view module, and Use for client (#253).
- The design planned a chart of each country's GDP share next to its company share. It is not in the code.
- The design said the drill-down needs a `LoginPrompt` and `pageParams(locals.interactive, url)`; the second argument is
  now the public keys.

## Testing

Vitest, no network. Share maths, filters, colours, bands, layout and views are pure and tested with small fixtures; the
generated files are checked for shape and for the documented unmatched list; the loaders are run with anonymous and
interactive locals; the components are rendered to HTML in `site-views.test.ts`. `pnpm run check:data` and
`pnpm run build:gdp` need the network and are run by hand.

## Out of scope

- A company-level treemap (no value per company), industry-by-country in dollars, and Damodaran industry aggregates.
- Anonymous filtering; only `band` is public.
- A region dimension on the pages (the data has regions; only the countries treemap uses them, for colour).
- The Companies page behind a tile (`docs/crosswalk.md`), and the Valuation page that Use for client opens.

## Behaviour

Each statement cites the Vitest tests that prove it (jan-ru/control-tower ADR-0016), as `file::describe::test`.

- Companies are counted per country, industry, region or sector, restricted by any mix of country, industry and sector
  lists; an empty list is no restriction and an unknown name matches nothing.
  `src/lib/size/size.test.ts::countBy::counts companies per value of a dimension`
  `src/lib/size/size.test.ts::countBy::restricts by country, industry and sector, in any combination`
  `src/lib/size/size.test.ts::countBy::treats an empty list as no restriction and unknown names as matching nothing`
- Shares are of the global total, with a rest-of-world item that is absent when nothing is left and present for GDP,
  where the countries do not add up to the world.
  `src/lib/size/size.test.ts::shareOfGlobal::gives absolute and percent of the global total, plus the rest of the world`
  `src/lib/size/size.test.ts::shareOfGlobal::has no rest when the selection is everything`
  `src/lib/size/size.test.ts::shareOfGlobal::keeps a rest when the global total is larger than the sum of all items (GDP)`
- One country and one industry give a cross cell with the count and its shares of the global total, the country and the
  industry; it is null for an unknown name.
  `src/lib/size/size.test.ts::crossCell::gives the count and the shares of the global total, the country and the industry`
  `src/lib/size/size.test.ts::crossCell::is null for an unknown country or industry`
- An industry takes the colour of the sector most of its companies are in, every industry and country of the real file has
  a colour, and the label text stays readable on every fill.
  `src/lib/size/size.test.ts::dominantSector::takes the sector most of an industry belongs to, alphabetical on a tie`
  `src/lib/size/size.test.ts::dominantSector::covers all 94 industries of the real file with a sector that has a colour`
  `src/lib/size/size.test.ts::sector colours::keeps the dark label text readable (WCAG AA, 4.5:1) on every fill`
  `src/lib/size/size.test.ts::region colours::maps every country of the real file to a region that has a colour`
- The URL is read into a validated selection: repeated parameters are sorted and de-duplicated, unknown values are
  dropped, and each selection is capped.
  `src/lib/size/nav.test.ts::parseSizeNav::defaults to companies with nothing selected`
  `src/lib/size/nav.test.ts::parseSizeNav::reads repeated parameters, sorted and without duplicates`
  `src/lib/size/nav.test.ts::parseSizeNav::drops unknown values and unknown measures`
  `src/lib/size/nav.test.ts::parseSizeNav::caps each selection`
- GDP is a valid measure only on the countries page with no industry or sector restriction.
  `src/lib/size/nav.test.ts::parseSizeNav::allows GDP only on the countries page with no industry or sector restriction`
- A band is a whole number from 1 to `MAX_BAND`; anything else is band 1.
  `src/lib/size/nav.test.ts::parseSizeNav::reads a band as a whole number from 1 to MAX_BAND, and anything else as 1`
- `sizeHref` writes one canonical URL whatever order the facets were chosen in, leaves out defaults and band 1, and reads
  back to the same selection.
  `src/lib/size/nav.test.ts::sizeHref::writes one canonical URL whatever order the facets were chosen in`
  `src/lib/size/nav.test.ts::sizeHref::writes a band above 1 and leaves out band 1`
  `src/lib/size/nav.test.ts::sizeHref::leaves out defaults`
  `src/lib/size/nav.test.ts::sizeHref::round trips`
- Every query parameter the size pages read is in `ISR_ALLOW_QUERY`, and only parameters they read are public.
  `src/lib/size/nav.test.ts::query parameters and the ISR cache layer::lists every parameter the size pages read in ISR_ALLOW_QUERY (Vercel drops the others)`
  `src/lib/size/nav.test.ts::query parameters and the ISR cache layer::makes public only parameters the size pages read`
- An anonymous request reads an empty query, or only the keys a page names as public; an interactive request reads all of
  it.
  `src/lib/server/access.test.ts::pageParams::hands the real query to interactive requests`
  `src/lib/server/access.test.ts::pageParams::hands an empty query to anonymous requests`
  `src/lib/server/access.test.ts::pageParams::hands anonymous requests only the keys a page names as public`
- On `/countries`, an anonymous visitor gets the default view whatever the query says, except the band; a signed-in
  request applies the query and adds the macro rows.
  `src/routes/(explore)/countries/page.server.test.ts::countries loader::gives anonymous visitors the default view, whatever the query says`
  `src/routes/(explore)/countries/page.server.test.ts::countries loader::follows the band for anonymous visitors too, and only the band`
  `src/routes/(explore)/countries/page.server.test.ts::countries loader::applies the query for logged-in requests`
- On `/industries`, an anonymous visitor gets the default view whatever the query says, except the band; a signed-in
  request applies the query.
  `src/routes/(explore)/industries/page.server.test.ts::industries loader::gives anonymous visitors the default view, whatever the query says`
  `src/routes/(explore)/industries/page.server.test.ts::industries loader::follows the band for anonymous visitors too, and only the band`
  `src/routes/(explore)/industries/page.server.test.ts::industries loader::applies the query for logged-in requests`
- A band is a run of the ranking within `BAND_RATIO` and `BAND_MAX`, with at least `BAND_MIN` items (a smaller last band
  joins the one before), and the bands cover every value once, in order.
  `src/lib/size/bands.test.ts::bandRanges::starts a new band where a value falls below the largest one over BAND_RATIO`
  `src/lib/size/bands.test.ts::bandRanges::holds at most BAND_MAX items in a band, also when the values are equal`
  `src/lib/size/bands.test.ts::bandRanges::gives every band at least BAND_MIN items and joins a smaller last band to the one before`
  `src/lib/size/bands.test.ts::bandRanges::covers every value exactly once, in order`
- A band shows its items and the rest as one grey "more" tile with their true total, none on the last band; a band
  number past the last is clamped, and the tile's id is one no real name has.
  `src/lib/size/bands.test.ts::bandOf::shows the first band and the rest as one "more" tile, pinned to the bottom-right`
  `src/lib/size/bands.test.ts::bandOf::has no "more" tile on the last band`
  `src/lib/size/bands.test.ts::bandOf::clamps the band asked for to the bands there are`
  `src/lib/size/bands.test.ts::bandOf::uses an id no real name can have`
- Both views give the band that `nav` asks for and keep every tile for the data table, and the largest band of all
  countries has a "more" tile.
  `src/lib/size/view.test.ts::the treemap bands::gives each view the band of its tiles that nav asks for, clamped, and keeps every tile for the table`
  `src/routes/(explore)/countries/page.server.test.ts::countries loader::gives the largest band a "more" tile, and more than one band, for all countries`
- The squarified layout fills the rectangle with areas proportional to the values, keeps every rectangle inside it
  without overlap, and drops zero and negative values.
  `src/lib/size/treemap.test.ts::squarify::fills the rectangle and gives each item an area proportional to its value`
  `src/lib/size/treemap.test.ts::squarify::keeps every rectangle inside the bounds and never overlaps two`
  `src/lib/size/treemap.test.ts::squarify::handles one item, zero and negative values, and an empty input`
- The pinned "more" tile is laid out last in the bottom-right corner with its true area and a strip of its own, in a
  nested layout too.
  `src/lib/size/treemap.test.ts::squarify with a pinned item::lays the pinned item out last, in the bottom-right corner, with its true area`
  `src/lib/size/treemap.test.ts::squarify with a pinned item::gives the pinned item a strip of its own, so no other tile is squeezed into a sliver beside it`
  `src/lib/size/treemap.test.ts::squarify with a pinned item::pins a group last in a nested layout`
- The "more" tile links to the next band and says what it is without offering to select; the data table lists every item
  but not the "more" tile; the band navigation offers only the ways that exist.
  `src/lib/components/site-views.test.ts::Treemap with a band::links the grey "more" tile to the next band and says what it is, without offering to select`
  `src/lib/components/site-views.test.ts::Treemap with a band::lists every item in the data table, the band's and the smaller ones, but not the "more" tile`
  `src/lib/components/site-views.test.ts::BandNav::links to the larger and the smaller band, and says which ranks are shown`
  `src/lib/components/site-views.test.ts::BandNav::offers only the way that exists at either end, and nothing for a single band`
- The countries view colours countries by region with a legend, says how much of the total the tiles cover, and marks a
  dated GDP value with its year.
  `src/lib/size/view.test.ts::countriesView::colours countries by region, with a legend, and says how much of the total the countries cover`
  `src/lib/size/view.test.ts::countriesView::marks a dated GDP value with its year and covers part of world GDP`
- With GDP the countries view uses the World Bank world total, names the countries with no GDP and has no industry
  breakdown; with companies the selected countries' industries are a second treemap coloured by sector.
  `src/lib/size/view.test.ts::countriesView::uses GDP against the World Bank world total and says what it means`
  `src/lib/size/view.test.ts::countriesView::colours the industry breakdown by sector`
- The industries view colours industries by sector with a legend, shows the countries of the selected industries, and
  gives the cross cell for one country and one industry.
  `src/lib/size/view.test.ts::industriesView::defaults to every industry by company count, coloured by sector, with a legend`
  `src/lib/size/view.test.ts::industriesView::shows the countries of the selected industries, and restricts by country`
  `src/lib/size/view.test.ts::industriesView::gives the cross cell for one country and one industry`
- Every NYU country is mapped to the World Bank or listed as unmatched, each World Bank country is used once, and the
  unmatched countries are listed in `docs/size.md`.
  `src/lib/gdp.test.ts::the generated gdp.json::accounts for every NYU country, mapped or listed as unmatched`
  `src/lib/gdp.test.ts::the generated gdp.json::uses each World Bank country once`
  `src/lib/gdp.test.ts::the generated gdp.json::lists the unmatched countries in docs/size.md`
- Name matching reports a manual entry whose target is not a World Bank name, refuses two NYU names for one country, and
  keeps Jersey and Guernsey out of the manual table.
  `src/lib/gdp-match.test.ts::matchCountries::reports a manual entry whose target is not a World Bank name`
  `src/lib/gdp-match.test.ts::matchCountries::refuses two NYU names for one country (GDP would be counted twice)`
  `src/lib/gdp-match.test.ts::matchCountries::keeps Jersey and Guernsey out of the manual table (both would map to the Channel Islands)`
- A country's GDP is looked up by NYU name, and a country without GDP is left out of the value map.
  `src/lib/gdp.test.ts::gdp helpers::looks a GDP up by NYU country name`
  `src/lib/gdp.test.ts::gdp helpers::builds the value map for shareOfGlobal, leaving out countries without GDP`
- The macro table keeps the latest five years counted from the newest value, summarizes the latest value and the average,
  gives no average with fewer than three values, and has one row per selected country in the order chosen.
  `src/lib/macro.test.ts::macro helpers::keeps the latest five years, oldest first, counting from the newest year with a value`
  `src/lib/macro.test.ts::macro helpers::summarizes the latest value and the average`
  `src/lib/macro.test.ts::macro helpers::gives no average with fewer than three values, and nothing without values`
  `src/lib/macro.test.ts::macro helpers::builds one row per selected country, in the order selected`
- The generated `macro.json` keeps at most five years per rate, oldest first, and covers the countries of `gdp.json`.
  `src/lib/macro.test.ts::the generated macro.json::keeps at most five years per rate, oldest first`
  `src/lib/macro.test.ts::the generated macro.json::covers the countries of gdp.json by the same ISO3 codes`
- The macro table shows the latest value and the average per rate, with their years.
  `src/lib/components/site-views.test.ts::MacroTable::shows the latest value and the average per rate, with their years`
- `admin` and `mayUseClient` reach a page only on an interactive request, so the cached public copy of `/industries` never
  shows Use for client.
  `src/routes/layout.server.test.ts::root layout load::hides admin and mayUseClient on a request that may be cached`
  `src/routes/layout.server.test.ts::root layout load::passes admin and mayUseClient on an interactive request`
- Use for client sets the open client's industry, marks it as picked on Industries and clears the reason.
  `src/lib/client/session.test.ts::useIndustry::sets the industry, picked on Industries, and clears the reason`
- Interactive requests get `private, no-store` and the anonymous view is cached for a day, which the loaders ask for with
  `public, s-maxage=86400`.
  `src/routes/(explore)/countries/page.server.test.ts::countries loader::asks for a day of public caching, on an anonymous and an interactive request alike`
  `src/routes/(explore)/industries/page.server.test.ts::industries loader::asks for a day of public caching, on an anonymous and an interactive request alike`
  `src/hooks.server.test.ts::handle::treats a session plus the matching bypass cookie as interactive and private`
- The Use for client link appears only with exactly one industry selected and an open client in the tab.
  `src/lib/client/session.test.ts::useForClientOf::offers the link only to a person who may use the Client page, with one industry and a named client`
  `src/lib/client/session.test.ts::useForClientOf::reads the tab only when the person and the selection allow a link`
- Both routes are in `ACCESS_PAGES`, and a signed-in person without the grant sees the anonymous view.
  `src/hooks.server.test.ts::handle: page access (ADR-015)::opens /countries and /industries only with their grant, and gives anyone else the anonymous view`
