# Page access per person, and the Settings page

- **Date:** 2026-12-08
- **Status:** written after the fact; describes the code as it is at release 2026.12.08
- **Issue:** #186
- **Decision record:** ADR-015 (extends ADR-014)

## Goal

Decide, per signed-in person, which pages they may use, from the host's environment and nothing else, and give an
administrator a page that shows the rules in force and writes the new value to paste into the host.

## Decisions

| Question | Decision |
|---|---|
| Who can sign in | Unchanged: Google-verified addresses on `ALLOWED_EMAILS` (ADR-014). |
| Who is an admin | Addresses on `ADMIN_EMAILS`. An admin must also be on `ALLOWED_EMAILS` to sign in. |
| What others may use | `PAGE_ACCESS`; unset or unreadable grants nothing. |
| Where the rules are stored | Only in those environment variables. The app writes nothing; a change takes a redeploy. |
| What is matched | The route SvelteKit matched (`event.route.id` without its `(group)` segments), never the raw URL, which SvelteKit decodes before matching (`/%66inancials` is served by `/financials`). |
| When | In `hooks.server.ts`, on every request. A data request has its page's route, so it is covered by the page's permission. |
| Settings for anyone else | A 404, which says nothing about the page. |

## Pages and paths (`server/page-access.ts`)

- **`ACCESS_PAGES`**, in menu order: `/` Multiples, `/countries`, `/industries`, `/companies`, `/classification` (Find
  Industry), `/financials`, `/financials/valuation`, `/financials/client`. A route below one belongs to it, and the
  longest match wins, so Valuation and Client are separate permissions from Financials.
- **`OPEN_PATHS`**: `/about` and `/login`, and the routes below them, are open to everyone.
- **`/settings`** is for admins only.
- **Any other route is closed** to everyone, signed in or not. A test walks `src/routes` and fails for a route that is
  in neither list, so a new route must be classified.

## `PAGE_ACCESS`

- Entries separated by `;`, each `<address>=<pages>`; pages is `*` (every page) or comma-separated paths from
  `ACCESS_PAGES`. Example: `a@x.test=*; b@y.test=/financials,/countries`.
- Addresses are compared lower-cased; spaces around parts are ignored.
- Fails closed: an entry without `=`, with not exactly one address, or a path that is not in `ACCESS_PAGES`, grants
  nothing for that part.
- `formatPageAccess` writes a stable value: addresses sorted, pages in menu order, people with no pages left out. It
  reads back to the same rules.

## The decision (`mayUse`)

1. No matched route: closed.
2. `/settings` and below: admins only.
3. A route in no page: open if it is under `OPEN_PATHS`, otherwise closed.
4. Not signed in: closed.
5. Admin: open.
6. Otherwise open when the person's grant is `*` or holds the page.

## What hooks set

| Local | Meaning |
|---|---|
| `authed` | Signed in and may use this page. Every existing check (loaders, `interactive`, downloads) follows it unchanged. |
| `denied` | Signed in but not allowed this page. Financials, Valuation and Client then show "Your account does not have access to this page. Ask an administrator." instead of the login prompt. |
| `admin` | The person is an admin. The layout passes it on only for an interactive request, so the Settings link never appears in a cached page. |
| `mayUseClient` | The person may use `/financials/client`, checked against that fixed route; used for *Use for client* on /industries. |
| `settings` | Only for an admin on `/settings`: the allowed addresses, the admins (both sorted) and the rules in force. |

A signed-in person without access to a public page gets the anonymous (cached) view of it. `/settings` is always sent
with `Cache-Control: private, no-store`.

## The Settings page (`routes/settings/`)

- Reads only `locals.settings`, never `$app/env/private`. Without it, the load and the action are a 404.
- A grid: one row per person, admins first (with every page, and marked when they are missing from `ALLOWED_EMAILS`
  and so cannot sign in), then everyone else on `ALLOWED_EMAILS` with their current grant. Columns are *All pages* and
  each page in `ACCESS_PAGES`.
- *Create value* posts the ticked boxes (`access:<address>` fields). Only addresses on `ALLOWED_EMAILS` that are not
  admins are read, and unknown pages are ignored. The page then shows the new `PAGE_ACCESS` value with a copy button,
  and the grid shows what was submitted, not the rules in force. Nothing is stored.
- `noindex`.

## Behaviour

Each statement cites the Vitest tests that prove it (jan-ru/control-tower ADR-0016), as `file::describe::test`.

- A route below a page belongs to it, the longest match first, so Valuation and Client are permissions apart from
  Financials; no other path is a page.
  `src/lib/server/page-access.test.ts::accessPageOf::maps each page and the paths below it, the longest match first`
  `src/lib/server/page-access.test.ts::accessPageOf::gives the Client page its own permission, apart from Financials and Valuation`
  `src/lib/server/page-access.test.ts::accessPageOf::covers no other path`
- Every route in `src/routes` is a page, an open path or settings, so a new route cannot fall through unnoticed; route
  groups are dropped from the route id.
  `src/lib/server/page-access.test.ts::routePathOf::classifies every route in src/routes, so a new one cannot fall through unnoticed`
  `src/lib/server/page-access.test.ts::routePathOf::drops route groups and keeps the rest of the route id`
- `PAGE_ACCESS` reads `*` and lists of pages, lower-casing addresses, and fails closed on anything it cannot read.
  `src/lib/server/page-access.test.ts::parsePageAccess::reads all pages and lists of pages, lower-casing the address`
  `src/lib/server/page-access.test.ts::parsePageAccess::fails closed on anything it cannot read`
- `formatPageAccess` writes a stable value that reads back to the same rules.
  `src/lib/server/page-access.test.ts::formatPageAccess::writes a stable value that reads back the same`
- `mayUse` opens a page only to a person granted it, every page and alone `/settings` to an admin, and the open paths
  to everyone; every other route is closed.
  `src/lib/server/page-access.test.ts::mayUse::opens a page only to a granted person`
  `src/lib/server/page-access.test.ts::mayUse::gives an admin every page and alone the settings page`
  `src/lib/server/page-access.test.ts::mayUse::leaves only the open paths open and closes every other route`
- Hooks give a person only the pages `PAGE_ACCESS` grants, covering the paths below a page, and the anonymous view
  elsewhere; they fail closed when it is unset.
  `src/hooks.server.test.ts::handle: page access (ADR-015)::gives a person only the pages PAGE_ACCESS grants, and the anonymous view elsewhere`
  `src/hooks.server.test.ts::handle: page access (ADR-015)::covers the paths below a page and leaves uncovered pages open`
  `src/hooks.server.test.ts::handle: page access (ADR-015)::fails closed when PAGE_ACCESS is unset`
- Hooks decide on the matched route, not the raw URL, and close a route that is neither granted nor open, and an
  unmatched one.
  `src/hooks.server.test.ts::handle: page access (ADR-015)::decides on the matched route, not the raw URL, so an encoded path cannot slip past`
  `src/hooks.server.test.ts::handle: page access (ADR-015)::closes a route that is neither granted nor open, and an unmatched one`
- An admin gets every page and the settings data, and no one else does; an admin must be on `ALLOWED_EMAILS` to sign
  in at all.
  `src/hooks.server.test.ts::handle: page access (ADR-015)::gives an admin every page and the settings data, and no one else`
  `src/hooks.server.test.ts::handle: page access (ADR-015)::needs an admin on ALLOWED_EMAILS to sign in at all`
- `mayUseClient` says, on any page, whether the person may use the Client page; never for an anonymous visitor.
  `src/hooks.server.test.ts::handle: page access (ADR-015)::says whether the person may use the Client page, on any page`
  `src/hooks.server.test.ts::handle: page access (ADR-015)::never lets an anonymous visitor use the Client page`
- `/settings` is a 404 for anyone but an admin, on the load and the action.
  `src/routes/settings/page.server.test.ts::settings load::is a 404 for anyone who is not an admin on /settings`
  `src/routes/settings/page.server.test.ts::settings action::is a 404 for anyone who is not an admin`
- The Settings grid lists the admins first, then everyone else with their pages, and is never cached.
  `src/routes/settings/page.server.test.ts::settings load::lists the admins first, then everyone else with their pages, and is never cached`
- *Create value* writes the value for the ticked boxes, only for addresses on `ALLOWED_EMAILS` that are not admins,
  ignoring other field names and unknown pages; nothing ticked writes an empty value.
  `src/routes/settings/page.server.test.ts::settings action::writes the value for the ticked boxes, only for users on ALLOWED_EMAILS who are not admins`
  `src/routes/settings/page.server.test.ts::settings action::writes an empty value when nothing is ticked`
  `src/lib/server/page-access.test.ts::rulesFromForm::reads one field per address and ignores other names and unknown pages`
- The Settings page marks an admin missing from `ALLOWED_EMAILS`, shows the value with a copy button, and is
  `noindex`.
  `src/routes/settings/page.server.test.ts::settings page::marks only an admin missing from ALLOWED_EMAILS as unable to sign in`
  `src/routes/settings/page.server.test.ts::settings page::shows the created value with a copy button, and nothing of it before`
  `src/routes/settings/page.server.test.ts::settings page::is noindex`

## Out of scope

- Editing the host's environment from the app (the admin pastes the value).
- Groups or roles beyond admin and per-page grants.
