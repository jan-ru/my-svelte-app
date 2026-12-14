# The site shell: layout, top bar, side menus, About, error page and shared components

Paths: `src/app.html`, `src/routes/+layout.svelte`, `src/routes/+layout.server.ts`, `src/routes/+error.svelte`,
`src/routes/(explore)/+layout.svelte`, `src/routes/about/`, `src/lib/nav.ts`, `src/lib/error-view.ts`,
`src/lib/at.ts`, `src/lib/plural.ts`, `src/lib/icons.ts`, `src/lib/table.ts`, and the components `AppHeader`,
`SiteFooter`, `SideLayout`, `SideMenu`, `Callout`, `DataTable`, `Icon` and `ErrorMessage` in `src/lib/components/`.

- **Date:** 2026-12-09
- **Status:** written after the fact; describes the code as it is at release 2026.12.09
- **Issues:** #62 (footer), #108 (Horizon grid), #109 (menubar wraps on a phone), #114 (shell tokens), #121 (About
  menu), #122 (Company menu), #125 (Callout), #127 (AppHeader), #185 (About on Horizon cards), #192 (Explore first,
  About and Settings on the right), #110 and #258 (Client in the top bar)
- **Decision record:** none of its own. It rests on ADR-002 (the URL is the state), ADR-003 (public pages are cached,
  login unlocks) and ADR-015 (page access). The Client menu is in
  `docs/superpowers/specs/2026-12-09-client-navigation-design.md`.

## Goal

Give every page the same frame: a top bar with the work pages and the login, a footer with the data sources, a side
menu where a section has several pages, a shared set of small components, and one error page. The frame must work
without JavaScript and must never put something per person into a page that is cached for anonymous visitors.

## Decisions

| Question | Decision |
|---|---|
| What the root layout loads | Three flags from `locals`: `interactive`, `admin` and `mayUseClient`. |
| Per-person flags in cached pages | `admin` and `mayUseClient` are passed on only when `interactive` is true, so the cached public copy never shows Settings or Client. |
| Who is "logged in" in the bar | `interactive`, which is `locals.authed` for the page (signed in and allowed this page), not merely a session cookie. |
| Top bar versus side menu | The bar holds sections, the side menu the pages within one (#110). |
| Menu data | Pure functions and constants in `nav.ts`; the components only draw what they are given. |
| Client-side routing for Log in | The Log in link carries `data-sveltekit-reload`, a full page load. |
| Error text | The error page shows a safe message and a reference, never an upstream message (see `error-view.ts`). |
| CSP | Hash mode, set in `vite.config.ts`, so pages can stay cached; there is no nonce. |
| Icons | Inline SVG stroke paths on a 16px grid in `icons.ts`, drawn in `currentColor`. |

## The root layout

`src/routes/+layout.server.ts` returns `{ interactive, admin, mayUseClient }` from `locals`, set by `hooks.server.ts`
(see `docs/superpowers/specs/2026-12-08-page-access-design.md`):

- `interactive` is `locals.interactive`.
- `admin` is `locals.admin && locals.interactive`.
- `mayUseClient` is `locals.mayUseClient && locals.interactive`.

An interactive request is one that is never cached: a signed-in person on a page they may use, with the bypass cookie.
An anonymous request may be served from the ISR cache, and the cached copy is built from the first anonymous request.
Both per-person flags are therefore forced to false there, whatever `locals` says. The load takes nothing from the URL,
so it adds no query parameter to the cache key.

`src/routes/+layout.svelte` imports the fonts and the style sheets (tokens, the generated Horizon files, grid, global),
renders `AppHeader` with the app name "Fetch valuation multiples", the page's `pathname` and `search` and the three
flags, then the page, then `SiteFooter`. It also starts Vercel Analytics and Speed Insights in `onMount` through their
generic entry points and reports each route change in `afterNavigate`. The `/sveltekit` entry points are not used,
because they import `$app/stores`, which SvelteKit 3 removed.

`src/app.html` sets `lang="en"`, the favicon from `static/`, the viewport, `data-sveltekit-preload-data="hover"` on
the body and a `display: contents` wrapper. `static/` also holds `robots.txt` (disallows all crawlers), the two logos
the About page uses (`nyu_stern.svg`; `hva.svg` is not referenced by it) and two 2-byte placeholder files, `yesdelft` and
`bibliografie_placeholder`.

## The Content-Security-Policy

SvelteKit's `csp` option in `vite.config.ts` uses mode `hash`: it adds a hash for each of its own inline scripts, so a
page can be cached without a per-request nonce. The directives are `default-src 'self'`, `script-src 'self'`,
`style-src 'self' 'unsafe-inline'` (for `style=""` attributes), `img-src 'self' data:`, `connect-src 'self'`,
`object-src 'none'`, `base-uri 'self'`, `form-action 'self'` and `frame-ancestors 'none'`. Nothing outside the site is
loaded by a page. The end-to-end test loads each page and fails on a console error, which is how a CSP block shows up.

## The top bar (`AppHeader.svelte`, `nav.ts`)

One `<nav aria-label="Main">`, with no JavaScript needed:

- Left: the app name, linking to `/`, then `mainLinks(pathname, { client })`: Explore (to `/countries`, `EXPLORE_HOME`),
  Multiples (`/`), Financials, Valuation, and Client (`/financials/client`, `CLIENT_HOME`) only when `client` is true.
  Exactly the link for the current page has `aria-current="page"`. Explore is current on any of the four Explore pages
  (`inExplore`, an exact match on `EXPLORE_LINKS`).
- A spacer, then `aboutLink(pathname)` (About), on the right.
- Settings, a gear `Icon` with `aria-label="Settings"`, only when `admin` is true.
- Log out when `interactive`: a `POST` form to `logoutAction(here)`. Submitting it first runs `forgetClient()` and
  `forgetOpened()`, which clear what the tab keeps of the open client; the form still submits.
- Log in otherwise: a link to `loginHref(here)` with `data-sveltekit-reload`, because `/login` may only restore a
  cookie and redirect back, which client-side routing would not re-render. On `/login` itself it links to `here`.

`here` is `pathname + search`, so a selection or ticker survives the round trip. `loginHref` and `logoutAction` are in
`src/lib/return-path.ts` (see `docs/superpowers/specs/2026-11-26-google-sign-in-design.md`). The bar is one 44px row on
a desktop and wraps on a phone, each row staying a 44px touch target (`--shell-header-height`).

`SiteFooter.svelte` shows static text only, so it never varies a cached page: the four data sources as links, About and
GitHub, "For information only, not investment advice.", and, on `/financials`, a note that Yahoo Finance data is
unofficial and may be delayed.

## The side menus

`SideLayout.svelte` is the one frame for a page with a vertical menu. It renders `<div class="frame grid-page grid">`
with an `<aside>` (the `menu` snippet) and a `<div class="content">` (the page), on the Horizon grid (#108):

| Size | Columns | Menu | Content |
|---|---|---|---|
| S (phone) | 4 | 4, above the content | 4 |
| M | 8 | 2 | 6 |
| L | 12 | 2 | 10 |
| XL | 16 | 3 | 13 |

The aside is sticky from 600px (`--sapBreakpoint_M_Min`) and not on a phone, where it would cover the page.

`SideMenu.svelte` takes a `label` and `items` of `{ href, label, current, disabled? }` and draws
`<nav aria-label={label}>` with a list. The current item has `aria-current="page"`. An item with `disabled` is not a
link: it is a greyed `<span aria-disabled="true">` with the reason as its `title` and as screen-reader text
(`sr-only`). The Financials page uses this for a tab the data source cannot show.

`src/routes/(explore)/+layout.svelte` wraps Countries, Industries, Companies and Find Industry (`EXPLORE_LINKS`). Its
menu is `ClientMenu`, which draws only in the browser and only while a client is open, above a `SideMenu` labelled
"Explore" with the current page marked by an exact path match. `ClientMenu` gets
`mayUseClient={page.data.mayUseClient === true}` from the root layout's data. The Client menu itself is described in
`docs/superpowers/specs/2026-12-09-client-navigation-design.md`. Financials, Valuation and Client have their own
layouts, described in the Financials and Client specs; they use the same `SideLayout` and `SideMenu`.

## The About page (`src/routes/about/`)

`+page.server.ts` sets only `config = isrConfig(process.env.ISR_BYPASS_TOKEN)`, so the page is static and shares the
cache and login bypass of the other public pages. `/about` is in `OPEN_PATHS` (page access): everyone may open it.
The text is static, so the cached copy never varies.

The page is a `SideLayout` whose menu is a `SideMenu` labelled "On this page", with anchor links built from
`ABOUT_SECTIONS` in `nav.ts`: Pages (`#pages`), Public and signed in (`#access`) and Data sources (`#sources`). Each
is an `<h2>` with that `id`. The body has:

- A title "About" with an "In development" badge, and an intro paragraph.
- Pages: cards in three groups in menubar order (Explore, Multiples, Financials). A page that needs login shows a
  locked icon and "Sign-in required".
- Public and signed in: two sub-headings (`#public`, `#signed-in`).
- Data sources: NYU Stern (Damodaran), the classification tables, World Bank, Financial Modeling Prep, Yahoo Finance
  and Eulerpool, each with what it provides, and a `Callout` of role `note` saying the app only reads this data.
- A `<title>` and a meta description.

## The error page (`+error.svelte`, `error-view.ts`, `ErrorMessage.svelte`)

`errorView(status, message, errorId?)` is pure and returns `{ title, detail, reference }`:

- `title` comes from a table for 400, 401, 403, 404, 413, 429 and 503; any other status below 500 is "Request not
  handled" and 500 and above is "Something went wrong".
- `detail` is "There is no page at this address." for 404 whatever the framework says; otherwise the message, or "The
  request could not be completed." when it is empty.
- `reference` is `errorId` when given, else `null`. Only an unexpected error has one; the visitor can quote it and a log
  line can be found again.

`+error.svelte` derives the view from `page.status`, `page.error.message` and `page.error.errorId`, sets the title
"<title> – Fetch valuation multiples" and renders `ErrorMessage`: "Error <status>", an `<h1>` with the title, the
detail, the reference in `<code>` when there is one, and a link "Back to the multiples". It sits inside the root
layout, so the top bar and footer remain. The message shown is whatever the thrower marked safe; hooks and sources
keep upstream text out of it (ADR-004, `docs/logging.md`).

## Shared helpers and components

- `at(list, index)` and `get(record, key)` in `at.ts` read an element the data guarantees and throw a `RangeError`
  when there is none. The project rule is to use them instead of `!`.
- `plural(n, one, many)` returns `one` for exactly 1 and `many` for anything else, including 0 and 1.5.
- `icons.ts` holds `ICONS`, the paths for `close`, `external`, `up`, `down`, `locked` and `settings`, and `IconName`.
  `Icon.svelte` draws one at `1em`; with a `label` it is `role="img"` with `aria-label`, without one it is
  `aria-hidden="true"`.
- `Callout.svelte` has variants `info`, `negative` and `critical`. `negative` has `role="alert"` by default; the
  others have no role; an explicit `role` (`alert`, `note`, `status`) overrides.
- `table.ts` holds the `Column` and `Row` types and `isNegative(cell)`, true for a cell that starts with a hyphen, the
  real minus sign or a bracket followed by a digit. `DataTable.svelte` draws them: `scope="col"` headers (with an
  optional second line), the row label as `scope="row"` (a link when `href` is set, with `sub` after it), numeric
  cells aligned right and coloured when negative, a `note` row in one cell across all columns, a `summary` row, a
  `forecast` column shaded in its header and cells, an optional `sr-only` caption and a height cap when `tall`.

## Accessibility

- The bar and each side menu are `<nav>` landmarks with a label ("Main", "Explore", "On this page"); the current page
  is marked with `aria-current`, never by colour alone.
- Decorative icons are hidden from screen readers; an icon that carries meaning has a label.
- A disabled menu item says why, to screen readers as well as in a tooltip.
- An error `Callout` is announced (`role="alert"`).
- Tables use real headers with `scope`.
- The end-to-end test loads every public page and runs axe (WCAG 2 A and AA); a serious or critical violation fails
  it, as does a page error or CSP block (`e2e/smoke.spec.ts`; CI runs it, not `pnpm test`).

## Testing

- `src/routes/layout.server.test.ts` covers the root load.
- `src/lib/nav.test.ts`, `error-view.test.ts`, `at.test.ts`, `plural.test.ts` and `table.test.ts` cover the pure code.
- `src/lib/components/site-views.test.ts` renders `AppHeader`, `SideMenu`, `SideLayout`, `Callout`, `Icon`,
  `ErrorMessage` and `DataTable` on the server and checks the markup. The same file also holds the views of other
  features, which they cite.
- `src/routes/about/page.server.test.ts` renders the About page and checks its ISR config; `src/routes/shell.test.ts`
  renders the footer and reads the CSP in `vite.config.ts`, `app.html` and the analytics start-up in the root layout.
- `e2e/smoke.spec.ts` (Playwright, after a build) checks the menubar height, the 404 page and the side menu position
  on a phone and from M, and runs axe.

## Out of scope

- The pages' own content, apart from About.
- The Client menu (client navigation spec) and the Financials company menu (Financials spec).
- Login, sessions and page access (Google sign-in and page-access specs).
- Design tokens and the grid CSS (`docs/horizon-tokens.md`).
- Dark mode, language switching and a mobile menu button: the bar wraps instead.

## Behaviour

Each statement cites the Vitest tests that prove it (jan-ru/control-tower ADR-0016), as `file::describe::test`.

- The root layout passes `admin` and `mayUseClient` only on an interactive request, so a cached public copy never shows
  Settings or Use for client, and it never grants what the person lacks.
  `src/routes/layout.server.test.ts::root layout load::hides admin and mayUseClient on a request that may be cached`
  `src/routes/layout.server.test.ts::root layout load::passes admin and mayUseClient on an interactive request`
  `src/routes/layout.server.test.ts::root layout load::does not grant what the person lacks, even when interactive`
- The Explore pages are exactly the four in `EXPLORE_LINKS`, and Explore opens on Countries.
  `src/lib/nav.test.ts::explore navigation::recognises exactly the explore pages`
  `src/lib/nav.test.ts::explore navigation::opens on the first page`
- Each entry of the About menu points at a heading with that id, and the ids are unique.
  `src/lib/nav.test.ts::about sections::each menu entry points at a heading with that id`
  `src/lib/nav.test.ts::about sections::has unique ids`
- The work pages run from broad to narrow, and exactly the page you are on is marked; nothing is marked on a page
  outside the menu.
  `src/lib/nav.test.ts::mainLinks::lists the four work pages from broad to narrow`
  `src/lib/nav.test.ts::mainLinks::marks exactly the page you are on`
  `src/lib/nav.test.ts::mainLinks::marks nothing on a page outside the menu`
- Client follows Valuation in the bar only when asked, and links to the bare Client address, which equals the client
  module's.
  `src/lib/nav.test.ts::mainLinks::adds Client after Valuation only when asked`
  `src/lib/nav.test.ts::mainLinks::links Client to the bare Client page and marks it there`
  `src/lib/nav.test.ts::mainLinks::keeps its own copy of the Client address equal to the client module`
- The About link is current only on the About page.
  `src/lib/nav.test.ts::aboutLink::is marked only on the About page`
- The top bar is a labelled landmark that links the pages and marks the current one, with the work pages first and
  About after them.
  `src/lib/components/site-views.test.ts::AppHeader::links the pages and marks the current one`
  `src/lib/components/site-views.test.ts::AppHeader::puts the work pages first and About after them, on the right`
- Settings is a labelled gear between About and Log out, shown only to an admin.
  `src/lib/components/site-views.test.ts::AppHeader::shows Settings as a labelled gear only to an admin`
- Log in carries the way back to the current page, with its query, when logged out; Log out is a POST form when logged
  in.
  `src/lib/components/site-views.test.ts::AppHeader::offers Log in with the way back when logged out`
  `src/lib/components/site-views.test.ts::AppHeader::offers Log out as a form when logged in`
- Client appears in the bar only for a person who may use the Client page.
  `src/lib/components/site-views.test.ts::AppHeader::shows Client only when the person may use the Client page`
- Logging out clears the client kept in the tab, and the Log in link is a full page load (`data-sveltekit-reload`).
  `src/lib/components/site-views.test.ts::AppHeader::clears the tab's client and kept PDF when the logout form is submitted, and only then`
  `src/lib/components/site-views.test.ts::AppHeader::makes Log in a full page load`
- A side menu shows a disabled item greyed out with its reason, not as a link.
  `src/lib/components/site-views.test.ts::SideMenu::shows a disabled item greyed out with its reason, not as a link`
- The side layout puts the menu and content on the Horizon grid, and the two spans fill every row at each size.
  `src/lib/components/site-views.test.ts::SideLayout::puts the menu and the content on the Horizon grid: stacked on a phone, side by side from M`
  `src/lib/components/site-views.test.ts::SideLayout::fills every row of the grid at each size: the two spans add up to the column count`
- The About page has its three sections under a title with a badge, a card per page in menubar order that marks the
  pages needing sign-in, the data sources with a note that the app only reads them, and is cached through `isrConfig`.
  `src/routes/about/page.server.test.ts::about page::has the three sections its menu links to, under a title with the In development badge`
  `src/routes/about/page.server.test.ts::about page::has a card per page in menubar order, marking the pages that need sign-in`
  `src/routes/about/page.server.test.ts::about page::lists the data sources and says the app only reads them`
  `src/routes/about/page.server.test.ts::about page::is cached through isrConfig: for a day with a usable token, and not without one`
- The error page names a missing page plainly, keeps the safe message of an expected error, gives an unexpected error
  a generic title and its reference, and falls back for an unlisted status or an empty message.
  `src/lib/error-view.test.ts::errorView::names a missing page plainly, whatever the framework message says`
  `src/lib/error-view.test.ts::errorView::keeps the safe message of an expected error`
  `src/lib/error-view.test.ts::errorView::gives an unexpected error a generic title and its reference`
  `src/lib/error-view.test.ts::errorView::falls back for an unlisted status and an empty message`
- The error view shows the status, title, a way back and, for an unexpected error, the reference.
  `src/lib/components/site-views.test.ts::ErrorMessage::shows the status, title and a way back`
  `src/lib/components/site-views.test.ts::ErrorMessage::quotes the reference of an unexpected error`
- `at` and `get` return the value and throw a `RangeError` for a missing index or key.
  `src/lib/at.test.ts::at::returns the element, including negative-free edge positions`
  `src/lib/at.test.ts::at::throws for a missing index`
  `src/lib/at.test.ts::get::returns the value or throws for a missing key`
- `plural` uses the singular only for exactly one.
  `src/lib/plural.test.ts::plural::uses the singular for exactly one`
- An icon is hidden from screen readers when decoration, and an image with a name when labelled.
  `src/lib/components/site-views.test.ts::Icon::is hidden from screen readers when it is decoration`
  `src/lib/components/site-views.test.ts::Icon::is an image with a name when given a label`
- A negative `Callout` is announced as an alert by default; an info notice has no role, and a given role wins.
  `src/lib/components/site-views.test.ts::Callout::announces an error: negative is role alert by default`
  `src/lib/components/site-views.test.ts::Callout::has no role as an info notice, and takes the role it is given`
- `isNegative` is true only for a cell that starts with a minus sign or a bracket and a digit.
  `src/lib/table.test.ts::isNegative::is true only for a cell that starts with a minus sign or a bracket and a digit`
- `DataTable` writes headers with the row label as a row header, and colours only negative numeric cells.
  `src/lib/components/site-views.test.ts::DataTable::writes the headers, with the row label as a row header`
  `src/lib/components/site-views.test.ts::DataTable::aligns and colours only the negative numeric cells`
- `DataTable` links and escapes a row label, keeps one without `href` as text, and writes a caption for screen readers
  only when given one.
  `src/lib/components/site-views.test.ts::DataTable::links the row label and writes the sub text after it, escaping both`
  `src/lib/components/site-views.test.ts::DataTable::keeps a row label without href as text`
  `src/lib/components/site-views.test.ts::DataTable::writes a caption for screen readers only when given one`
- `DataTable` shows a note in one cell across every column, marks a summary row, shades a forecast column and caps a
  tall table's height.
  `src/lib/components/site-views.test.ts::DataTable::shows a note in one cell across every column instead of the cells`
  `src/lib/components/site-views.test.ts::DataTable::marks a summary row`
  `src/lib/components/site-views.test.ts::DataTable::shades a forecast column in its header and in every cell`
  `src/lib/components/site-views.test.ts::DataTable::caps the height when tall`
- The footer links the data sources, About and GitHub and adds the Yahoo notice on `/financials` only; the CSP is in
  hash mode with the directives above; `app.html` sets the language, favicon, viewport and preloading; and the layout
  starts Analytics and Speed Insights in `onMount` through the generic entry points and reports route changes. A page
  that breaks the CSP fails the Playwright smoke test.
  `src/routes/shell.test.ts::the footer::links the four data sources, About and GitHub, and says it is not investment advice`
  `src/routes/shell.test.ts::the footer::adds the Yahoo notice on /financials only`
  `src/routes/shell.test.ts::the Content-Security-Policy::is in hash mode with the directives the spec lists, and nothing loaded from outside the site`
  `src/routes/shell.test.ts::app.html::sets the language, the favicon, the viewport and preloading on hover`
  `src/routes/shell.test.ts::the analytics start-up::starts Analytics and Speed Insights in onMount through the generic entry points, and reports route changes`
