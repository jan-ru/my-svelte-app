# Client Navigation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Client in the top bar for people who may use the Client page, and a Client menu (the client's name, Overview, Valuation, Industry) above the side menu of every page that has one while a client is open in the tab.

**Architecture:** A pure `clientMenu(stored, pathname)` in `src/lib/client/menu.ts` builds the menu. A view component `ClientMenuPanel.svelte` draws it; a wiring component `ClientMenu.svelte` reads the tab's stored client in an `$effect` (only when `mayUseClient`) and re-reads it on navigation and on a `client-changed` event that `storeClient`/`forgetClient` dispatch. The Client page draws the same panel on the server from its own address. `mainLinks` gains an optional Client link, which `AppHeader` shows from the root layout's `mayUseClient`.

**Tech Stack:** SvelteKit 3, Svelte 5 runes, TypeScript, Vitest (server-render component tests with `svelte/server`), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-09-client-navigation-design.md`

## Global Constraints

- TypeScript only; Svelte `<script lang="ts">`. Imports in routes and components use `#lib/...`; files inside `src/lib/client/` import siblings relatively, as they do today.
- Data shapes `readonly`; build new values; no `!` (use `at()`/`get()` from `src/lib/at.ts`); no `console.*` in `src/`.
- `corepack pnpm run check` and `corepack pnpm run lint` 0 errors; `format:check` passes; max-statements 40. Run `svelte-autofixer` (Svelte MCP) on every Svelte component you write or change, until it reports nothing, if the tool is available to you; say so in the report either way.
- Node: `export PATH=/opt/homebrew/opt/node@24/bin:$PATH`; pnpm as `corepack pnpm`.
- Top bar: **Client** after Valuation, `href: '/financials/client'` (bare), current only on `/financials/client`, shown only when the root layout's `mayUseClient` is true.
- Menu items, in order: **Overview** → `clientPageHref(stored)`, current on `/financials/client`; **Valuation** → `valuationPageHref(stored)`, current on `/financials/valuation`; **Industry** → `/industries?industry=<each of the client's industry values>`, current on `/industries`, disabled with the reason `Choose an industry on Valuation first` when the client has no industry.
- Menu heading: `clientName(stored) ?? 'Client'`; "Not saved yet" under it when `unsaved(stored)`. The side menu's accessible label is `Client`.
- The menu is never in server-rendered HTML of a public page: on public pages it is drawn only in the browser, only when `mayUseClient` is true, only while a client is stored. No new query parameter on a public page; nothing logged; the server stores nothing.
- Event name: `client-changed`, dispatched on `window` after `storeClient` writes and after `forgetClient` removes.
- Every new tracked file must be owned by a feature in `features.toml` (CI's `features` step). `src/lib/client/**` is owned by the `client` feature; `src/lib/components/ClientMenu*.svelte` must be added to the `client` feature's `code`.
- Commit messages end with a `Co-Authored-By:` line naming the model that wrote the commit.

---

### Task 1: The menu model and the change event

**Files:**
- Create: `src/lib/client/menu.ts`
- Test: `src/lib/client/menu.test.ts`
- Modify: `src/lib/client/session.ts` (`storeClient`, `forgetClient`, a new `CLIENT_CHANGED`)
- Modify: `src/lib/client/session.test.ts`

**Interfaces:**
- Consumes: `StoredClient`, `clientName`, `unsaved`, `clientPageHref`, `valuationPageHref` (`./session`); `CLIENT_PATH` (`./view`); `VALUATION_PATH` (`../valuation/nav`); `MenuItem` (`../company-menu`).
- Produces: `INDUSTRIES_PATH = '/industries'`; `NO_INDUSTRY = 'Choose an industry on Valuation first'`; `interface ClientMenuView { readonly heading: string; readonly unsaved: boolean; readonly items: readonly MenuItem[] }`; `industriesHref(client: StoredClient): string | null`; `clientMenu(stored: StoredClient | null, pathname: string): ClientMenuView | undefined`; in `session.ts`: `CLIENT_CHANGED = 'client-changed'`.

- [ ] **Step 1: Write the failing test** `src/lib/client/menu.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import type { KvkExtract } from '../valuation/kvk';
import { parseValuationNav } from '../valuation/nav';
import { INDUSTRIES_PATH, NO_INDUSTRY, clientMenu, industriesHref } from './menu';
import { clientPageHref, valuationPageHref, type StoredClient } from './session';
import { clientQuery } from './view';

const extract: KvkExtract = {
	name: 'Voorbeeld B.V.',
	kvk: '12345678',
	activities: [{ code: '6201', title: 'Software', main: true }]
};
const SOFTWARE = 'Software (System & Application)';
const queryOf = (industry: string | null): string =>
	clientQuery(
		{
			...parseValuationNav(new URLSearchParams()),
			multiples: ['ev_ebitda', 'pe_trailing', 'ev_sales'],
			case: extract,
			industry
		},
		industry ? 'kvk' : null
	);
const client: StoredClient = { query: queryOf(SOFTWARE), saved: queryOf(SOFTWARE) };

describe('industriesHref', () => {
	it('selects the client industry on Industries', () => {
		expect(industriesHref(client)).toBe(`${INDUSTRIES_PATH}?industry=${encodeURIComponent(SOFTWARE).replace(/%20/g, '+')}`);
	});
	it('keeps every industry value, in order', () => {
		const two: StoredClient = { query: `${client.query}&industry=Banks`, saved: null };
		expect(new URLSearchParams(industriesHref(two)?.split('?')[1]).getAll('industry')).toEqual([SOFTWARE, 'Banks']);
	});
	it('is null without an industry', () => {
		expect(industriesHref({ query: queryOf(null), saved: null })).toBeNull();
		expect(industriesHref({ query: `${queryOf(null)}&industry=`, saved: null })).toBeNull();
	});
});

describe('clientMenu', () => {
	it('is undefined with no client open', () => {
		expect(clientMenu(null, '/industries')).toBeUndefined();
	});

	it("is headed by the client's name, and says when it is not saved", () => {
		expect(clientMenu(client, '/')).toMatchObject({ heading: 'Voorbeeld B.V.', unsaved: false });
		expect(clientMenu({ ...client, saved: null }, '/')?.unsaved).toBe(true);
	});

	it('falls back to Client without a name', () => {
		expect(clientMenu({ query: 'industry=Banks', saved: null }, '/')?.heading).toBe('Client');
	});

	it('links Overview, Valuation and Industry with the client', () => {
		expect(clientMenu(client, '/countries')?.items).toEqual([
			{ href: clientPageHref(client), label: 'Overview', current: false },
			{ href: valuationPageHref(client), label: 'Valuation', current: false },
			{ href: industriesHref(client), label: 'Industry', current: false }
		]);
	});

	it.each([
		['/financials/client', 'Overview'],
		['/financials/valuation', 'Valuation'],
		['/industries', 'Industry']
	])('marks the item for %s', (pathname, label) => {
		const current = clientMenu(client, pathname)?.items.filter((i) => i.current).map((i) => i.label);
		expect(current).toEqual([label]);
	});

	it('marks nothing on another page', () => {
		for (const pathname of ['/', '/countries', '/financials', '/about']) {
			expect(clientMenu(client, pathname)?.items.some((i) => i.current)).toBe(false);
		}
	});

	it('greys out Industry until the client has one', () => {
		const items = clientMenu({ query: queryOf(null), saved: null }, '/industries')?.items;
		expect(items?.at(-1)).toEqual({ href: INDUSTRIES_PATH, label: 'Industry', current: true, disabled: NO_INDUSTRY });
	});
});
```

The fallback test uses a query with no `case`, which `clientName` reads as no name; `clientPageHref` and `valuationPageHref` still build links from it.

- [ ] **Step 2: Run it to see it fail**

Run: `corepack pnpm exec vitest run src/lib/client/menu.test.ts`
Expected: FAIL, cannot find `./menu`.

- [ ] **Step 3: Write `src/lib/client/menu.ts`**

```ts
// src/lib/client/menu.ts
// The Client menu: the open client's name and its three pages (docs/superpowers/specs/2026-12-09-client-navigation-design.md).
// Pure. ClientMenu.svelte draws it in the browser from the tab's stored client; the Client page draws it on the server
// from its own address.
import type { MenuItem } from '../company-menu';
import { VALUATION_PATH } from '../valuation/nav';
import { clientName, clientPageHref, unsaved, valuationPageHref, type StoredClient } from './session';
import { CLIENT_PATH } from './view';

export const INDUSTRIES_PATH = '/industries';
export const NO_INDUSTRY = 'Choose an industry on Valuation first';

export interface ClientMenuView {
	readonly heading: string;
	readonly unsaved: boolean;
	readonly items: readonly MenuItem[];
}

/** Industries with the client's industry selected, through the `industry` parameter it already reads; null without one. */
export function industriesHref(client: StoredClient): string | null {
	const industries = new URLSearchParams(client.query).getAll('industry').filter((i) => i !== '');
	if (industries.length === 0) return null;
	return `${INDUSTRIES_PATH}?${new URLSearchParams(industries.map((i) => ['industry', i])).toString()}`;
}

function industryItem(client: StoredClient, current: boolean): MenuItem {
	const href = industriesHref(client);
	return href === null
		? { href: INDUSTRIES_PATH, label: 'Industry', current, disabled: NO_INDUSTRY }
		: { href, label: 'Industry', current };
}

/** The menu for the client open in the tab, with the item for `pathname` marked; undefined with no client open. */
export function clientMenu(stored: StoredClient | null, pathname: string): ClientMenuView | undefined {
	if (stored === null) return undefined;
	return {
		heading: clientName(stored) ?? 'Client',
		unsaved: unsaved(stored),
		items: [
			{ href: clientPageHref(stored), label: 'Overview', current: pathname === CLIENT_PATH },
			{ href: valuationPageHref(stored), label: 'Valuation', current: pathname === VALUATION_PATH },
			industryItem(stored, pathname === INDUSTRIES_PATH)
		]
	};
}
```

If importing `MenuItem` from `../company-menu` creates an import cycle or a lint complaint, define the identical `MenuItem` interface in `menu.ts` instead and say so.

- [ ] **Step 4: Run it to see it pass**

Run: `corepack pnpm exec vitest run src/lib/client/menu.test.ts`
Expected: PASS. If the `industriesHref` exact-string test fails only on how a space or `&` is encoded, compare with `new URLSearchParams([['industry', SOFTWARE]]).toString()` and use that expression in the test instead.

- [ ] **Step 5: Write the failing event test** — append to `src/lib/client/session.test.ts` (add `CLIENT_CHANGED` to the import from `./session`, and `vi` to the import from `vitest`; reuse the file's `memory`, `broken` and `query`):

```ts
describe('the client-changed event', () => {
	function listen() {
		const target = new EventTarget();
		const seen: string[] = [];
		target.addEventListener(CLIENT_CHANGED, (e) => seen.push(e.type));
		vi.stubGlobal('window', target);
		return seen;
	}

	it('is sent after storing and after forgetting', () => {
		const seen = listen();
		try {
			const storage = memory();
			storeClient({ query, saved: null }, storage);
			forgetClient(storage);
			expect(seen).toEqual([CLIENT_CHANGED, CLIENT_CHANGED]);
		} finally {
			vi.unstubAllGlobals();
		}
	});

	it('is not sent when storage fails', () => {
		const seen = listen();
		try {
			storeClient({ query, saved: null }, broken);
			forgetClient(broken);
			expect(seen).toEqual([]);
		} finally {
			vi.unstubAllGlobals();
		}
	});

	it('is skipped without a window, as on the server', () => {
		expect(() => {
			storeClient({ query, saved: null }, memory());
		}).not.toThrow();
	});
});
```

- [ ] **Step 6: Run it to see it fail**

Run: `corepack pnpm exec vitest run src/lib/client/session.test.ts`
Expected: FAIL, `CLIENT_CHANGED` is not exported.

- [ ] **Step 7: Change `src/lib/client/session.ts`**

Add after `CLIENT_STORAGE_KEY`:

```ts
/** Sent on `window` after the stored client changes, so a Client menu already on the page follows it. */
export const CLIENT_CHANGED = 'client-changed';

// There is no window on the server or in a test without one: nothing to tell, and nothing listening.
const announce = (): void => {
	try {
		window.dispatchEvent(new Event(CLIENT_CHANGED));
	} catch {
		// no window
	}
};
```

and call `announce();` as the last statement inside the `try` of `storeClient` (after `setItem`) and of `forgetClient` (after `removeItem`), so a failed write sends nothing.

- [ ] **Step 8: Run the client tests**

Run: `corepack pnpm exec vitest run src/lib/client/`
Expected: PASS.

- [ ] **Step 9: Check, lint, commit**

Run: `corepack pnpm test && corepack pnpm run check && corepack pnpm run lint && corepack pnpm run format:check`
Expected: 0 errors.

```bash
git add src/lib/client/menu.ts src/lib/client/menu.test.ts src/lib/client/session.ts src/lib/client/session.test.ts
git commit -m "client: the Client menu model and the client-changed event (#110)

Co-Authored-By: <the model that wrote this commit>"
```

---

### Task 2: Client in the top bar

**Files:**
- Modify: `src/lib/nav.ts` (`mainLinks`)
- Modify: `src/lib/nav.test.ts`
- Modify: `src/lib/components/AppHeader.svelte`
- Modify: `src/lib/components/site-views.test.ts` (the `AppHeader` describe)
- Modify: `src/routes/+layout.svelte`

**Interfaces:**
- Produces: `mainLinks(pathname: string, options?: { readonly client?: boolean }): readonly MainLink[]`; `AppHeader` prop `client?: boolean` (default `false`).

- [ ] **Step 1: Write the failing tests**

In `src/lib/nav.test.ts`, inside `describe('mainLinks', ...)`, add:

```ts
	it('adds Client after Valuation only when asked', () => {
		expect(mainLinks('/', { client: true }).map((l) => l.label)).toEqual([
			'Explore',
			'Multiples',
			'Financials',
			'Valuation',
			'Client'
		]);
		expect(mainLinks('/', { client: false }).map((l) => l.label)).not.toContain('Client');
	});
	it('links Client to the bare Client page and marks it there', () => {
		const client = mainLinks('/financials/client', { client: true }).find((l) => l.label === 'Client');
		expect(client).toEqual({ href: '/financials/client', label: 'Client', current: true });
		expect(
			mainLinks('/financials/client', { client: true })
				.filter((l) => l.current)
				.map((l) => l.label)
		).toEqual(['Client']);
	});
```

In `src/lib/components/site-views.test.ts`, inside `describe('AppHeader', ...)`, add:

```ts
	it('shows Client only when the person may use the Client page', () => {
		expect(html(AppHeader, props)).not.toContain('href="/financials/client"');
		const out = html(AppHeader, { ...props, interactive: true, client: true });
		expect(out).toMatch(/>Valuation<\/a>\s*<a[^>]*href="\/financials\/client"[^>]*>Client<\/a>/);
	});
```

(If the existing markup puts other text between the two links, loosen the regex to `/>Valuation<\/a>[\s\S]*?href="\/financials\/client"[^>]*>Client<\/a>/` and keep the order check.)

- [ ] **Step 2: Run them to see them fail**

Run: `corepack pnpm exec vitest run src/lib/nav.test.ts src/lib/components/site-views.test.ts`
Expected: FAIL.

- [ ] **Step 3: Change `mainLinks` in `src/lib/nav.ts`**

Replace the function with:

```ts
/**
 * The work pages of the menubar, with the one for `pathname` marked, from broad to narrow: countries and industries,
 * multiples per industry, one company, its valuation, and the client when `client` is set (someone who may use the
 * Client page, on a request that is never cached). About sits apart, on the right (`aboutLink`).
 */
export function mainLinks(pathname: string, options: { readonly client?: boolean } = {}): readonly MainLink[] {
	return [
		{ href: EXPLORE_HOME, label: 'Explore', current: inExplore(pathname) },
		{ href: '/', label: 'Multiples', current: pathname === '/' },
		{ href: '/financials', label: 'Financials', current: pathname === '/financials' },
		{ href: '/financials/valuation', label: 'Valuation', current: pathname === '/financials/valuation' },
		...(options.client === true
			? [{ href: CLIENT_HOME, label: 'Client', current: pathname === CLIENT_HOME }]
			: [])
	];
}
```

and above it:

```ts
/** The Client page's bare address: it opens the client kept in the tab, or the Open form when there is none. */
export const CLIENT_HOME = '/financials/client';
```

(`src/lib/nav.ts` does not import from `src/lib/client/`, to keep the shell free of client code; the constant repeats `CLIENT_PATH` on purpose. Add a test line `expect(CLIENT_HOME).toBe(CLIENT_PATH)` in `nav.test.ts`, importing `CLIENT_PATH` from `./client/view`.)

- [ ] **Step 4: Change `AppHeader.svelte`**

Add the prop `client = false` (type `client?: boolean`, documented "true for someone who may use the Client page, on a request that is never cached") and pass it: `{#each mainLinks(pathname, { client }) as link (link.href)}`. Update the component's doc comment ("the four work pages" → "the work pages").

- [ ] **Step 5: Pass it from the root layout**

In `src/routes/+layout.svelte`, widen the `data` type to `{ interactive: boolean; admin: boolean; mayUseClient: boolean }` and add `client={data.mayUseClient}` to `<AppHeader ...>`.

- [ ] **Step 6: Run the tests to see them pass**

Run: `corepack pnpm exec vitest run src/lib/nav.test.ts src/lib/components/site-views.test.ts`
Expected: PASS (the existing `AppHeader` label-order test still lists no Client, since `client` defaults to false).

- [ ] **Step 7: Check, lint, autofixer, commit**

Run: `corepack pnpm test && corepack pnpm run check && corepack pnpm run lint && corepack pnpm run format:check`
Expected: 0 errors.

```bash
git add src/lib/nav.ts src/lib/nav.test.ts src/lib/components/AppHeader.svelte src/lib/components/site-views.test.ts src/routes/+layout.svelte
git commit -m "nav: Client in the top bar for people who may use it (#110)

Co-Authored-By: <the model that wrote this commit>"
```

---

### Task 3: The Client menu on every page with a side menu

**Files:**
- Create: `src/lib/components/ClientMenuPanel.svelte` (view)
- Create: `src/lib/components/ClientMenu.svelte` (wiring)
- Modify: `src/lib/components/site-views.test.ts` (render tests of both)
- Modify: `src/routes/(explore)/+layout.svelte`
- Modify: `src/routes/financials/+page.svelte`
- Modify: `src/routes/financials/valuation/+page.svelte`
- Modify: `src/routes/financials/client/+page.svelte`
- Modify: `features.toml` (the `client` feature's `code`)

**Interfaces:**
- Consumes: `clientMenu`, `ClientMenuView` (`#lib/client/menu`); `loadClient`, `CLIENT_CHANGED`, `clientQueryOf` (`#lib/client/session`); `SideMenu.svelte`.
- Produces: `ClientMenuPanel` props `{ view: ClientMenuView }`; `ClientMenu` props `{ mayUseClient: boolean; pathname: string }`.

- [ ] **Step 1: Write the failing render tests** — in `src/lib/components/site-views.test.ts`, import `ClientMenu` and `ClientMenuPanel` beside the other components, and add:

```ts
describe('ClientMenuPanel', () => {
	const view = {
		heading: 'Voorbeeld B.V.',
		unsaved: false,
		items: [
			{ href: '/financials/client?case=x', label: 'Overview', current: true },
			{ href: '/financials/valuation?case=x', label: 'Valuation', current: false },
			{ href: '/industries', label: 'Industry', current: false, disabled: 'Choose an industry on Valuation first' }
		]
	};
	it("shows the client's name above its three pages, in a menu labelled Client", () => {
		const out = html(ClientMenuPanel, { view });
		expect(out).toContain('Voorbeeld B.V.');
		expect(out).toContain('aria-label="Client"');
		expect(out).toMatch(/<a[^>]*aria-current="page"[^>]*>Overview<\/a>/);
		expect(out).toContain('>Valuation</a>');
		expect(out).toContain('Choose an industry on Valuation first');
		expect(out).not.toContain('Not saved yet');
	});
	it('says when the client is not saved', () => {
		expect(html(ClientMenuPanel, { view: { ...view, unsaved: true } })).toContain('Not saved yet');
	});
});

describe('ClientMenu', () => {
	it('renders nothing on the server: the client lives in the browser tab', () => {
		for (const mayUseClient of [true, false]) {
			const out = html(ClientMenu, { mayUseClient, pathname: '/industries' });
			expect(out).not.toContain('aria-label="Client"');
		}
	});
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `corepack pnpm exec vitest run src/lib/components/site-views.test.ts`
Expected: FAIL, the components do not exist.

- [ ] **Step 3: Write `src/lib/components/ClientMenuPanel.svelte`**

```svelte
<script lang="ts">
	import type { ClientMenuView } from '#lib/client/menu';
	import SideMenu from './SideMenu.svelte';

	/** The open client's name, "Not saved yet" when it has unsaved changes, and its three pages. */
	let { view }: { view: ClientMenuView } = $props();
</script>

<section class="client-menu">
	<p class="heading">{view.heading}</p>
	{#if view.unsaved}<p class="unsaved">Not saved yet</p>{/if}
	<SideMenu label="Client" items={view.items} />
</section>

<style>
	.client-menu {
		margin-bottom: var(--space-4);
	}
	.heading {
		margin: 0 0 var(--space-1);
		font-weight: 600;
		overflow-wrap: anywhere;
	}
	.unsaved {
		margin: 0 0 var(--space-2);
		font-size: var(--font-size-sm);
		color: var(--text-muted);
	}
</style>
```

Use only CSS custom properties that already exist in `src/lib/styles/` (check with `grep -r -- '--text-muted\|--font-size-sm\|--space-1' src/lib/styles`); if one is missing, use the closest existing token and say which.

- [ ] **Step 4: Write `src/lib/components/ClientMenu.svelte`**

```svelte
<script lang="ts">
	import { clientMenu, type ClientMenuView } from '#lib/client/menu';
	import { CLIENT_CHANGED, loadClient } from '#lib/client/session';
	import ClientMenuPanel from './ClientMenuPanel.svelte';

	/**
	 * The Client menu, drawn in the browser while a client is open in this tab. Nothing on the server, on the cached
	 * public copy (mayUseClient is false there), or for someone who may not use the Client page. It reads the stored
	 * client again on every navigation and whenever storeClient or forgetClient announces a change.
	 */
	let { mayUseClient, pathname }: { mayUseClient: boolean; pathname: string } = $props();

	let view = $state<ClientMenuView | undefined>(undefined);

	$effect(() => {
		if (!mayUseClient) {
			view = undefined;
			return;
		}
		const at = pathname;
		const read = (): void => {
			view = clientMenu(loadClient(), at);
		};
		read();
		window.addEventListener(CLIENT_CHANGED, read);
		return () => {
			window.removeEventListener(CLIENT_CHANGED, read);
		};
	});
</script>

{#if view}<ClientMenuPanel {view} />{/if}
```

The effect depends on `mayUseClient` and `pathname`, so a navigation to another path re-reads; a change on the same path (Valuation editing its query, Use for client, Save) arrives through `client-changed`.

- [ ] **Step 5: Run the render tests to see them pass**

Run: `corepack pnpm exec vitest run src/lib/components/site-views.test.ts`
Expected: PASS.

- [ ] **Step 6: Place it on the pages**

1. `src/routes/(explore)/+layout.svelte`: import `ClientMenu`; inside `{#snippet menu()}`, before the Explore `SideMenu`, add
   `<ClientMenu mayUseClient={page.data.mayUseClient === true} pathname={page.url.pathname} />`.
2. `src/routes/financials/+page.svelte`: import `ClientMenu` and `page` from `$app/state` if not imported; inside `{#snippet menu()}`, before the Company `SideMenu`, add `<ClientMenu mayUseClient={data.mayUseClient} pathname={page.url.pathname} />`. If `data.mayUseClient` is not typed on this page's data, use `page.data.mayUseClient === true`.
3. `src/routes/financials/valuation/+page.svelte`: the same, before its Company `SideMenu` (this page already reads `data.mayUseClient`).
4. `src/routes/financials/client/+page.svelte`: replace the inline `SideMenu` in its `menu` snippet with the panel drawn on the server from the page's own address:
   - in the script: `import ClientMenuPanel from '#lib/components/ClientMenuPanel.svelte';`, `import { clientMenu } from '#lib/client/menu';`, and `clientQueryOf` from `#lib/client/session` if not imported;
   - `const menuView = $derived.by(() => { const q = clientQueryOf(page.url.search); return q === null ? undefined : clientMenu({ query: q, saved: q }, page.url.pathname); });` then `const shownMenu = $derived(menuView && { ...menuView, unsaved: notSaved });` (`notSaved` already exists on the page);
   - snippet body: `{#if shownMenu}<ClientMenuPanel view={shownMenu} />{/if}`.
   Remove imports that become unused (`SideMenu`, `valuationHref` if only the menu used them). Without a client in the address the side is empty and the Open form shows as before.
5. `features.toml`: add `"src/lib/components/ClientMenu.svelte", "src/lib/components/ClientMenuPanel.svelte"` to the `client` feature's `code`, and run `python3.14 ../control-tower/scripts/features.py --root .` after `git add` of the new files (it reads tracked files). Expected: OK.

- [ ] **Step 7: Run svelte-autofixer, then check everything**

Run the Svelte MCP `svelte-autofixer` on `ClientMenu.svelte`, `ClientMenuPanel.svelte` and every route file changed, until it reports nothing (skip if the tool is unavailable and say so).
Run: `corepack pnpm test && corepack pnpm run check && corepack pnpm run lint && corepack pnpm run format:check`
Expected: 0 errors.

- [ ] **Step 8: Build and run the existing e2e client tests**

Run: `corepack pnpm run build && corepack pnpm run test:e2e -- --grep "client"`
Expected: PASS. If the e2e harness cannot run locally (browser missing), run `corepack pnpm exec playwright install chromium` once; if it still cannot, say so in the report.

- [ ] **Step 9: Commit**

```bash
git add src/lib/components/ClientMenu.svelte src/lib/components/ClientMenuPanel.svelte src/lib/components/site-views.test.ts "src/routes/(explore)/+layout.svelte" src/routes/financials/+page.svelte src/routes/financials/valuation/+page.svelte src/routes/financials/client/+page.svelte features.toml
git commit -m "client: the Client menu above the side menu of every page, while a client is open (#110)

Co-Authored-By: <the model that wrote this commit>"
```

---

### Task 4: End-to-end tests and docs

**Files:**
- Modify: `e2e/smoke.spec.ts`
- Modify: `docs/financials.md` (Client page section)
- Modify: `docs/adr/0017-client-files.md` (*Across pages* section)
- Modify: `AGENTS.md` (Client page bullet; `CLAUDE.md` is a symlink to it)
- Modify: `docs/superpowers/specs/2026-12-09-client-navigation-design.md` (the Client page bullet under *Pages*)

- [ ] **Step 1: Extend the cross-page e2e test** — in `e2e/smoke.spec.ts`, in `test('the open client goes along to Valuation and Industries and comes back changed', ...)`, right after `await expect(page).not.toHaveURL(/opened=/);` add:

```ts
	// Client in the top bar, and the Client menu on the Client page itself
	await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Client' })).toBeVisible();
	const clientMenu = page.getByRole('navigation', { name: 'Client' });
	await expect(clientMenu.getByRole('link', { name: 'Overview' })).toHaveAttribute('aria-current', 'page');
```

and right after `await page.goto('/industries?industry=Advertising');` (the first one) add:

```ts
	// the Client menu sits above Explore on Industries, with the client's name and its pages
	await expect(page.getByText('E2E B.V.', { exact: true })).toBeVisible();
	await expect(clientMenu.getByRole('link', { name: 'Overview' })).toHaveAttribute('href', /\/financials\/client\?.*case=/);
	await expect(clientMenu.getByRole('link', { name: 'Valuation' })).toHaveAttribute('href', /\/financials\/valuation\?/);
```

and after `await expect(page).toHaveURL(/\/financials\/valuation\?.*industry=Advertising/);` add:

```ts
	// on Valuation the menu follows the new industry without a reload
	await expect(clientMenu.getByRole('link', { name: 'Valuation' })).toHaveAttribute('aria-current', 'page');
	await expect(clientMenu.getByRole('link', { name: 'Industry' })).toHaveAttribute('href', /industry=Advertising/);
```

and at the end, after Close client and the last `page.goto('/industries?industry=Advertising')`, add:

```ts
	await expect(page.getByRole('navigation', { name: 'Client' })).toHaveCount(0);
```

In `test('an anonymous visitor never sees Use for client', ...)` add:

```ts
	await expect(page.getByRole('navigation', { name: 'Client' })).toHaveCount(0);
	await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Client' })).toHaveCount(0);
```

If a locator matches more than one element (for example the client's name in the heading and the menu), scope it to the menu's section (`page.locator('.client-menu')`) and say so.

- [ ] **Step 2: Run the e2e tests**

Run: `corepack pnpm run build && corepack pnpm run test:e2e`
Expected: PASS, with no page errors, CSP blocks or serious axe violations.

- [ ] **Step 3: Docs**

1. `docs/financials.md`, Client page section: add a paragraph — "**Navigation.** People who may use the Client page see **Client** in the top bar; it opens the client kept in the tab, or the Open form. While a client is open, every page with a side menu (the Explore pages, Financials, Valuation and the Client page) shows the **Client menu** above its own: the client's name, *Not saved yet* when there are unsaved changes, and Overview, Valuation and Industry (Industries with the client's industry selected; greyed out until it has one). It is drawn in the browser from the tab's storage (`ClientMenu.svelte`, `client/menu.ts`), so it is never in a cached page; `storeClient` and `forgetClient` send `client-changed` so it follows edits on the same page."
2. `docs/adr/0017-client-files.md`, *Across pages* section: one sentence — "Client in the top bar and a Client menu above the side menu of every page that has one (#110, `docs/superpowers/specs/2026-12-09-client-navigation-design.md`) make the open client visible and lead between its pages."
3. `AGENTS.md`, Client page bullet: after "logout clears it)" insert "; Client sits in the top bar for people who may use it, and a Client menu (`ClientMenu.svelte`, from `client/menu.ts`) above every side menu while a client is open, drawn only in the browser".
4. The spec, *Pages*, Client page bullet: replace it with "**Client page** (`src/routes/financials/client/+page.svelte`): it already has a side layout with a small Client menu; that menu is now `ClientMenuPanel` built by `clientMenu` from the page's own address on the server (so it works without JavaScript), with the page's own *Not saved yet* state. Without a client in the address the side is empty and the Open form shows as now."

- [ ] **Step 4: Check and commit**

Run: `corepack pnpm test && corepack pnpm run check && corepack pnpm run lint && corepack pnpm run format:check && python3.14 ../control-tower/scripts/features.py --root .`
Expected: all pass.

```bash
git add e2e/smoke.spec.ts docs/financials.md docs/adr/0017-client-files.md AGENTS.md docs/superpowers/specs/2026-12-09-client-navigation-design.md
git commit -m "client: e2e and docs for the Client navigation (#110)

Co-Authored-By: <the model that wrote this commit>"
```
