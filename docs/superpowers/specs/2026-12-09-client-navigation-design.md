# Client navigation: Client in the top bar, and a Client menu wherever a client is open

Date: 2026-12-09. Status: design approved.
Related: #110 (menus), PR 4 of `docs/superpowers/specs/2026-12-06-client-files-design.md`, ADR-017 (client files), #108 (Horizon follow-ups).

## Why

The Client page (`/financials/client`) has no link anywhere: it is reached by its address or through *Back to the client* on Valuation. A client, once open in the tab, is carried to Valuation and /industries, but nothing on those pages says which client is open or leads between its pages. The client-files spec planned the fix as its PR 4: **Client** in the top bar, and a side menu of Overview, Valuation and Industry.

## Decisions

| Question | Decision |
|---|---|
| Top bar | **Client**, after Valuation, linking to the bare `/financials/client`; shown only when `mayUseClient` |
| Where the Client menu appears | On every page with a side menu, while a client is open in the tab: the four Explore pages, Financials, Valuation and the Client page |
| With the page's own menu | The Client menu sits above it; the Explore and Company menus stay |
| Items | Overview, Valuation, Industry |
| Industry leads to | `/industries` with the client's industry selected (the existing `industry` parameter) |
| How it is drawn | In the browser, by one component (`ClientMenu`) placed in each side-menu area, from a pure `clientMenu` function |
| #110 | Closed by this work, with its decisions recorded; its styling leftovers move to #108 |

The rule from #110, recorded here: **the top bar holds sections, the side menu the pages within one.** Financials and Valuation stay as they are.

## The top bar

- `mainLinks(pathname, options?)` in `src/lib/nav.ts` gains `{ client: boolean }`. With `client: true` it adds `{ href: '/financials/client', label: 'Client', current: pathname === '/financials/client' }` after Valuation; without it, the list is as today.
- `AppHeader.svelte` passes `client: mayUseClient`, from the root layout's data (`mayUseClient` is true only for a signed-in person who may use the Client page, on an interactive request; never on the cached copy).
- The link is the bare address. The Client page already redirects a bare address to the client open in the tab, or shows the Open form when there is none, so the link needs no JavaScript.

## The Client menu

`clientMenu(stored, pathname)` in `src/lib/client/menu.ts` (pure) returns `undefined` when `stored` is `null`, and otherwise:

```ts
interface ClientMenuView {
	readonly heading: string; // clientName(stored) ?? 'Client'
	readonly unsaved: boolean; // unsaved(stored)
	readonly items: readonly SideMenuItem[]; // the shape SideMenu takes: href, label, current, disabled?
}
```

| Item | Link | Current on | Disabled |
|---|---|---|---|
| Overview | `clientPageHref(stored)` | `/financials/client` | never |
| Valuation | `valuationPageHref(stored)` | `/financials/valuation` | never |
| Industry | `/industries?industry=<each of the client's industries>` | `/industries` | when the client has no industry yet: "Choose an industry on Valuation first" |

The client's industries are the `industry` values of its stored query, the parameter `useIndustry` sets. The link uses only parameters /industries already reads, so caching and `ISR_ALLOW_QUERY` are unaffected.

`ClientMenu.svelte` (`src/lib/components/`) takes `mayUseClient` and draws, when `clientMenu` returns a view:

- the heading (the client's name) with "Not saved yet" under it when `unsaved`, as on the Client page;
- `SideMenu` with `label="Client"` and the items.

It reads the stored client in an `$effect` only when `mayUseClient` is true, so it draws nothing on the server, on the cached copy, for someone without access, before the script runs, or when no client is open. It re-reads:

- on every navigation (it depends on `page.url`);
- on a `client-changed` event on `window`, which `storeClient` and `forgetClient` in `session.ts` dispatch in the browser after they write. So the Valuation link and the "Not saved yet" mark follow edits on Valuation, *Use … for client* and Save without a navigation.

Logging out already clears the stored client (`forgetClient` in `AppHeader`), so the menu goes with it.

## Pages

- **Explore layout** (`src/routes/(explore)/+layout.svelte`): `ClientMenu` above the Explore `SideMenu`, with `mayUseClient` from `page.data`. This covers Countries, Industries, Companies and Find Industry.
- **Financials** (`src/routes/financials/+page.svelte`) and **Valuation** (`src/routes/financials/valuation/+page.svelte`): `ClientMenu` above the Company `SideMenu`.
- **Client page** (`src/routes/financials/client/+page.svelte`): it already has a side layout with a small Client menu; that menu is now `ClientMenuPanel` built by `clientMenu` from the page's own address on the server (so it works without JavaScript), with the page's own *Not saved yet* state. Without a client in the address the side is empty and the Open form shows as now.
- Valuation's *Back to the client* link stays; it is prominent and tested. Removing it is not part of this work.

## Privacy and caching

- The server learns nothing new and stores nothing; the client's name exists only in the tab's own page, drawn by the browser.
- Nothing is logged.
- Cached public pages never contain the Client menu or the Client link: both depend on `mayUseClient`, which is false on the cached copy, and the menu also on the tab's storage.
- No new query parameter on a public page.

## Testing

- `src/lib/client/menu.test.ts`: `undefined` with no client; the heading from the name and its fallback; `unsaved`; each item's link; the current item on each of the three paths and none elsewhere; Industry with one industry, two industries, and none (disabled with its reason).
- `src/lib/nav.test.ts`: `mainLinks` with and without `client`, and Client current on `/financials/client`.
- `src/lib/client/session.test.ts`: `storeClient` and `forgetClient` dispatch `client-changed` when a `window` exists, and do not throw without one.
- A render test of `ClientMenu` (as the other components have): nothing without `mayUseClient` or without a stored client; the heading, mark and items with one.
- `e2e/smoke.spec.ts`: after opening the test extract, the Client menu shows on Valuation and on `/industries`, its Overview link carries the client, and the top bar has Client; an anonymous visitor to `/industries` sees neither the Client link nor the Client menu.

## Docs and #110

- `docs/financials.md` (Client page section) and ADR-017's *Across pages* section: the top bar link and the Client menu.
- `AGENTS.md`'s Client page bullet: one clause on the Client menu.
- #110: the PR closes it, and its description records the decisions above. A comment on #108 takes over #110's leftovers: the side menu on the layout grid's own column helpers, and its hand-written colours (`--blue-05`, `--blue-80`).

## Not in this design

- Removing *Back to the client* from Valuation.
- The client's name in the top bar.
- A Client menu on pages without a side menu (Multiples, About).
- Peer-screen ticks in the client file (a separate follow-up).

## Delivery

One PR: `clientMenu` and its tests, `mainLinks`, the `client-changed` event, `ClientMenu` in the Explore layout, Financials, Valuation and the Client page, the top bar, e2e, docs. Closes #110.
