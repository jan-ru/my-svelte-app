# Client across pages (PR 3 of client files) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Carry the open client between the Client page, the Valuation page and /industries in the browser tab. Mark a client whose settings changed since it was last opened or saved as "not saved yet". Add **Use for client** on /industries.

**Architecture:** The open client lives in the tab's `sessionStorage` as `{ query, saved }`. `query` is the Client page's canonical query: the Valuation query plus `from`. `saved` is the query last opened from or saved into a client PDF. `src/lib/client/session.ts` holds pure functions for every rule (canonical form, merging, "not saved yet", Use for client) plus three storage helpers that never throw. The pages call them from `$effect`, which runs only in the browser. The server still stores nothing. The one new server fact is `mayUseClient`, whether the signed-in person may use the Client page. Hooks compute it, and the root layout passes it on interactive requests only.

**Tech Stack:** SvelteKit 3 / Svelte 5 runes, TypeScript, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-06-client-files-design.md` (Pieces 4 and 5, Flow "Work", Testing). PR 1 (#251) and PR 2 (#252) are merged.

## Global Constraints

- CLAUDE.md conventions bind every task:
  - readonly data shapes;
  - `at()` instead of `!`;
  - `#lib/...` imports in routes; relative imports inside `src/lib`;
  - `pnpm run check`, `pnpm run lint` and `pnpm run format:check` at 0 errors;
  - `svelte-autofixer` on every changed `.svelte` file until it reports nothing.
- Node 24: put `/opt/homebrew/opt/node@24/bin` first on `PATH` and run pnpm as `corepack pnpm`.
- Playwright starts its web server with plain `pnpm`. Make a shim outside the repo with `corepack enable --install-directory /private/tmp/claude-501/s/586116762496/scratchpad/bin pnpm` and put that directory first on `PATH` for e2e runs. Nothing in the repo changes for this.
- The server stores nothing. Client data reaches only the page address (as now) and this tab's `sessionStorage`. No new log events. Never log a company name, KvK number, ticker or industry.
- `sessionStorage` is touched only in the browser: from `$effect`, `onMount` or an event handler, never during SSR. Every read and write goes through `loadClient`, `storeClient` or `forgetClient`, which catch every error (private mode, full storage).
- **/industries is a public, ISR-cached page.** Nothing about clients may reach its server-rendered HTML, its load data for anonymous requests, or its query parameters:
  - no new query parameter on /industries;
  - Use for client is rendered only in the browser, after reading `sessionStorage`;
  - it appears only when `data.mayUseClient` is true, which the root layout sets only on interactive requests.
- Commit messages end with a blank line and `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Rulings (decided while planning)

1. **Script on a public page.** The spec says public pages stay without JavaScript. SvelteKit already hydrates every page, so this PR adds no new script to /industries. It adds a few lines that act only when `data.mayUseClient` is true, which is never on the cached anonymous copy.
2. **The selected industry.** Use for client appears when exactly one industry is selected on /industries (`data.nav.industries.length === 1`). With none or several there is nothing to use.
3. **No generic link rewriting.** Valuation builds links that deliberately leave the case (`leaveCaseHref`, `clearHref`, `kvkAction`). Instead of rewriting links, the client is carried by links built from the stored client:
   - "Back to the client" on Valuation;
   - Use for client on /industries;
   - a bare `/financials/client` that redirects to the stored client.

   PR 4's top-bar links use the same functions.
4. **Closing a client.** The Client page gets **Close client**. It clears the stored client and the kept PDF and shows the empty Client page. Without it, the bare-address redirect would keep a client open for the life of the tab.
5. **Which pages update the store:**
   - The Valuation page updates the stored client only when its `case` has the stored client's KvK number. A different case, or no case, leaves the store unchanged.
   - The Client page always shows the client in its address. A client with another KvK number replaces the stored one.
6. **`from`.**
   - It changes only on Open (the file's value, or `kvk` for a fresh extract) and through Use for client (`industries`).
   - Changing the Sector on the Valuation page keeps `from`, because the summary describes how the industry was first chosen.
   - Use for client also clears `why`; the Valuation page asks for a reason when the industry differs from the KvK suggestion.
7. **"Not saved yet" baseline.**
   - Open of a saved file sets `saved` to the query.
   - Open of a fresh extract, or a client address reached any other way, sets `saved` to null, which counts as unsaved.
   - A successful Save sets `saved` to the saved query.
   - Queries are compared in canonical form (`clientQueryOf`: parse, then `valuationHref`), never as raw strings.
8. **What was opened.** The Open action's redirect gains `opened=saved` or `opened=new`. The Client page reads it once to set the baseline, then replaces the address without it. The "Start fresh from the extract" link carries `opened=new`. Without JavaScript the parameter is harmless; the server ignores it.
9. **An industry the list cannot confirm.**
   - On Valuation, when the industry list failed to load (`data.industries` is empty), an industry the page dropped is kept in the store, as PR 2 did for Save.
   - When the list loaded but lacks the industry (a Use for client name missing from the P/E workbook), Valuation drops it. The Client summary then says "(no longer available)", as in PR 2.
   - `data.test.ts` already checks that the crosswalk and the company list use the same industries; the workbook list is checked only by `pnpm run check:data`.
10. **Peer-screen ticks are deferred.** The spec's encoding note says they join "once PR 3 puts them in the URL". Today they are position-indexed state inside `PeerScreen.svelte`. Putting them in the URL means new `ValuationNav` fields, which belong in their own small PR. Task 6 updates the spec line to say so.
11. **Logout** does not clear `sessionStorage`. After logout the Client page and Use for client are closed to the visitor, so the stored client is not shown. It goes when the tab closes. Recorded in ADR-017 as a known limit.

## File map

- Create `src/lib/client/session.ts`, `src/lib/client/session.test.ts` (Task 1).
- Modify `src/lib/client/view.ts`: export `clientQuery` (Task 1).
- Modify `src/hooks.server.ts`, `src/app.d.ts`, `src/hooks.server.test.ts`, `src/routes/+layout.server.ts` (Task 2).
- Modify `src/routes/financials/client/+page.server.ts`, `page.server.test.ts`, `+page.svelte`; update `e2e/smoke.spec.ts` (Task 3).
- Modify `src/routes/financials/valuation/+page.svelte` (Task 4).
- Modify `src/routes/(explore)/industries/+page.svelte` (Task 5).
- Modify `e2e/smoke.spec.ts`, `docs/adr/0017-client-files.md`, `docs/financials.md`, `AGENTS.md` (CLAUDE.md is a symlink to it) and the spec (Task 6).

---

### Task 1: `session.ts`, the stored client as pure functions

**Files:**
- Modify: `src/lib/client/view.ts` (export `clientQuery`)
- Create: `src/lib/client/session.ts`
- Test: `src/lib/client/session.test.ts`

**Interfaces:**
- Consumes:
  - `clientQuery`, `CLIENT_PATH` and `parseIndustryFrom` from `./view`;
  - `parseValuationNav`, `valuationHref` and `VALUATION_PATH` from `../valuation/nav`;
  - `decodeCase` from `../valuation/case`.
- Produces (later tasks import these exact names):
  - `CLIENT_STORAGE_KEY = 'client'`, `MAX_STORED = 16_384`;
  - `interface StoredClient { readonly query: string; readonly saved: string | null }`;
  - `type OpenedKind = 'saved' | 'new'`, `OPENED_PARAM = 'opened'`, `parseOpened(raw: string | null): OpenedKind | null`;
  - `clientQueryOf(search: string): string | null`;
  - `parseStored(raw: string | null): StoredClient | null`;
  - `kvkOf(client: StoredClient): string | null`, `clientName(client: StoredClient): string | null`;
  - `unsaved(client: StoredClient): boolean`;
  - `onClientPage(stored: StoredClient | null, query: string, opened: OpenedKind | null): StoredClient`;
  - `afterSave(client: StoredClient): StoredClient`;
  - `onValuationPage(stored: StoredClient | null, valuationQuery: string, industryChecked: boolean): StoredClient | null`;
  - `useIndustry(client: StoredClient, industry: string): StoredClient`;
  - `clientPageHref(client: StoredClient): string`, `valuationPageHref(client: StoredClient): string`;
  - `type ClientStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>`;
  - `loadClient(storage?: ClientStorage): StoredClient | null`, `storeClient(client: StoredClient, storage?: ClientStorage): void`, `forgetClient(storage?: ClientStorage): void`.

- [ ] **Step 1: Export `clientQuery` from `view.ts`**

In `src/lib/client/view.ts`, change `const clientQuery = (` to `export const clientQuery = (` and give it a doc comment:

```ts
/** The Client page's query for a client: the Valuation query plus `from`. */
export const clientQuery = (nav: ValuationNav, from: IndustryFrom | null): string => {
```

- [ ] **Step 2: Write the failing tests**

Create `src/lib/client/session.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { encodeCase } from '../valuation/case';
import type { KvkExtract } from '../valuation/kvk';
import { parseValuationNav, valuationHref } from '../valuation/nav';
import {
	CLIENT_STORAGE_KEY,
	MAX_STORED,
	afterSave,
	clientName,
	clientPageHref,
	clientQueryOf,
	forgetClient,
	kvkOf,
	loadClient,
	onClientPage,
	onValuationPage,
	parseOpened,
	parseStored,
	storeClient,
	unsaved,
	useIndustry,
	valuationPageHref,
	type ClientStorage,
	type StoredClient
} from './session';
import { clientQuery } from './view';

const extract: KvkExtract = {
	name: 'Voorbeeld B.V.',
	kvk: '12345678',
	activities: [{ code: '6201', title: 'Software', main: true }]
};
const other: KvkExtract = { ...extract, name: 'Ander B.V.', kvk: '87654321' };
const SOFTWARE = 'Software (System & Application)';
const navOf = (e: KvkExtract, industry: string | null = SOFTWARE) => ({
	...parseValuationNav(new URLSearchParams()),
	case: e,
	industry
});
const query = clientQuery(navOf(extract), 'kvk');
const valuationQuery = (nav: ReturnType<typeof navOf>): string => valuationHref(nav).split('?')[1] ?? '';

/** An in-memory storage, or one that throws on every call (private mode, quota). */
function memory(): ClientStorage & { readonly items: Map<string, string> } {
	const items = new Map<string, string>();
	return {
		items,
		getItem: (k) => items.get(k) ?? null,
		setItem: (k, v) => void items.set(k, v),
		removeItem: (k) => void items.delete(k)
	};
}
const broken: ClientStorage = {
	getItem: () => {
		throw new Error('blocked');
	},
	setItem: () => {
		throw new Error('full');
	},
	removeItem: () => {
		throw new Error('blocked');
	}
};

describe('clientQueryOf', () => {
	it('is the canonical Client query, whatever order the address had', () => {
		const shuffled = new URLSearchParams(query);
		const reordered = new URLSearchParams([...shuffled].reverse());
		reordered.set('opened', 'saved');
		expect(clientQueryOf(reordered.toString())).toBe(query);
		expect(clientQueryOf(`?${query}`)).toBe(query);
	});

	it('is null without a case', () => {
		expect(clientQueryOf('symbol=AAPL')).toBeNull();
		expect(clientQueryOf('')).toBeNull();
	});

	it('keeps an industry and countries it cannot check against a list', () => {
		const sp = new URLSearchParams(query);
		sp.set('industry', 'Unknown Industry');
		sp.append('cs', 'Netherlands');
		const out = new URLSearchParams(clientQueryOf(sp.toString()) ?? '');
		expect(out.get('industry')).toBe('Unknown Industry');
		expect(out.getAll('cs')).toEqual(['Netherlands']);
	});
});

describe('parseStored', () => {
	it('reads a stored client back, canonical', () => {
		expect(parseStored(JSON.stringify({ query, saved: null }))).toEqual({ query, saved: null });
		expect(parseStored(JSON.stringify({ query, saved: query }))).toEqual({ query, saved: query });
	});

	it('refuses anything else', () => {
		expect(parseStored(null)).toBeNull();
		expect(parseStored('not json')).toBeNull();
		expect(parseStored('null')).toBeNull();
		expect(parseStored(JSON.stringify({ query: 'symbol=AAPL', saved: null }))).toBeNull();
		expect(parseStored(JSON.stringify({ query, saved: 3 }))).toBeNull();
		expect(parseStored(JSON.stringify({ query: 7, saved: null }))).toBeNull();
		expect(parseStored('x'.repeat(MAX_STORED + 1))).toBeNull();
	});
});

describe('the stored client', () => {
	const fresh: StoredClient = { query, saved: null };

	it('names the client and its KvK number', () => {
		expect(kvkOf(fresh)).toBe('12345678');
		expect(clientName(fresh)).toBe('Voorbeeld B.V.');
	});

	it('is unsaved until its query is the saved one', () => {
		expect(unsaved(fresh)).toBe(true);
		expect(unsaved(afterSave(fresh))).toBe(false);
		expect(afterSave(fresh)).toEqual({ query, saved: query });
	});

	it('links to the Client page with from, and to the Valuation page without it', () => {
		expect(clientPageHref(fresh)).toBe(`/financials/client?${query}`);
		const valuation = new URL(valuationPageHref(fresh), 'http://x.test');
		expect(valuation.pathname).toBe('/financials/valuation');
		expect(valuation.searchParams.has('from')).toBe(false);
		expect(valuation.searchParams.get('case')).toBe(encodeCase(extract));
	});
});

describe('onClientPage', () => {
	it('takes the baseline from what Open opened', () => {
		expect(onClientPage(null, query, 'saved')).toEqual({ query, saved: query });
		expect(onClientPage({ query, saved: query }, query, 'new')).toEqual({ query, saved: null });
	});

	it('keeps the baseline of the same client, and starts unsaved for another', () => {
		const changed = clientQuery({ ...navOf(extract), peers: ['MSFT'] }, 'kvk');
		expect(onClientPage({ query, saved: query }, changed, null)).toEqual({ query: changed, saved: query });
		const another = clientQuery(navOf(other), 'kvk');
		expect(onClientPage({ query, saved: query }, another, null)).toEqual({ query: another, saved: null });
		expect(onClientPage(null, query, null)).toEqual({ query, saved: null });
	});

	it('reads the opened marker', () => {
		expect(parseOpened('saved')).toBe('saved');
		expect(parseOpened('new')).toBe('new');
		expect(parseOpened('other')).toBeNull();
		expect(parseOpened(null)).toBeNull();
	});
});

describe('onValuationPage', () => {
	const stored: StoredClient = { query: clientQuery(navOf(extract), 'industries'), saved: null };

	it('takes the Valuation settings of the same client and keeps from', () => {
		const next = onValuationPage(stored, valuationQuery({ ...navOf(extract), peers: ['MSFT'] }), true);
		const sp = new URLSearchParams(next?.query ?? '');
		expect(sp.getAll('peer')).toEqual(['MSFT']);
		expect(sp.get('from')).toBe('industries');
		expect(next?.saved).toBeNull();
	});

	it('leaves the store alone for another case, no case, no client, or no change', () => {
		expect(onValuationPage(stored, valuationQuery(navOf(other)), true)).toBeNull();
		expect(onValuationPage(stored, 'symbol=AAPL', true)).toBeNull();
		expect(onValuationPage(null, valuationQuery(navOf(extract)), true)).toBeNull();
		expect(onValuationPage(stored, valuationQuery(navOf(extract)), true)).toBeNull();
	});

	it('drops the industry the page cleared, but keeps one the page could not check', () => {
		const cleared = onValuationPage(stored, valuationQuery(navOf(extract, null)), true);
		expect(new URLSearchParams(cleared?.query ?? '').has('industry')).toBe(false);
		expect(onValuationPage(stored, valuationQuery(navOf(extract, null)), false)).toBeNull();
	});
});

describe('useIndustry', () => {
	it('sets the industry, picked on Industries, and clears the reason', () => {
		const sp = new URLSearchParams(query);
		sp.set('why', 'Closer to the peers');
		const withReason: StoredClient = { query: clientQueryOf(sp.toString()) ?? '', saved: query };
		const used = useIndustry(withReason, 'Advertising');
		const out = new URLSearchParams(used.query);
		expect(out.get('industry')).toBe('Advertising');
		expect(out.get('from')).toBe('industries');
		expect(out.has('why')).toBe(false);
		expect(used.saved).toBe(query);
	});
});

describe('storage', () => {
	it('stores, loads and forgets the client under one key', () => {
		const storage = memory();
		expect(loadClient(storage)).toBeNull();
		storeClient({ query, saved: null }, storage);
		expect([...storage.items.keys()]).toEqual([CLIENT_STORAGE_KEY]);
		expect(loadClient(storage)).toEqual({ query, saved: null });
		forgetClient(storage);
		expect(loadClient(storage)).toBeNull();
	});

	it('never throws when storage refuses', () => {
		expect(loadClient(broken)).toBeNull();
		expect(() => {
			storeClient({ query, saved: null }, broken);
			forgetClient(broken);
		}).not.toThrow();
	});
});
```

- [ ] **Step 3: Run the tests to see them fail**

Run: `corepack pnpm exec vitest run src/lib/client/session.test.ts`
Expected: FAIL, `./session` cannot be resolved.

- [ ] **Step 4: Write `session.ts`**

Create `src/lib/client/session.ts`:

```ts
// src/lib/client/session.ts
// The open client, kept in this browser tab's session storage (docs/superpowers/specs/2026-12-06-client-files-design.md,
// ADR-017), so the Client page, the Valuation page and Use for client on /industries share it. Pure functions for
// every rule, plus three storage helpers that never throw. Browser only: call the helpers from an $effect, onMount or
// an event handler, never while rendering on the server.
import { decodeCase } from '../valuation/case';
import { VALUATION_PATH, parseValuationNav, valuationHref } from '../valuation/nav';
import { CLIENT_PATH, clientQuery, parseIndustryFrom } from './view';

export const CLIENT_STORAGE_KEY = 'client';
/** A stored value longer than this is ignored; the address limits keep a real client far below it. */
export const MAX_STORED = 16_384;

export interface StoredClient {
	/** The Client page's query, canonical: the Valuation query plus `from`. */
	readonly query: string;
	/** The query as last opened from or saved into a client PDF; null when it never was. */
	readonly saved: string | null;
}

/** What the Open action opened, as its redirect says; the Client page reads it once and drops it. */
export type OpenedKind = 'saved' | 'new';
export const OPENED_PARAM = 'opened';
export const parseOpened = (raw: string | null): OpenedKind | null => (raw === 'saved' || raw === 'new' ? raw : null);

/**
 * The canonical Client query of an address's query string, or null when it holds no client (no case). The industry
 * and countries are kept as they are: the pages that wrote them checked them, and no list is at hand here.
 */
export function clientQueryOf(search: string): string | null {
	const sp = new URLSearchParams(search);
	const industry = sp.get('industry');
	const nav = parseValuationNav(sp, industry ? [industry] : [], sp.getAll('cs'));
	return nav.case ? clientQuery(nav, parseIndustryFrom(sp.get('from'))) : null;
}

const caseOf = (query: string) => decodeCase(new URLSearchParams(query).get('case'));
export const kvkOf = (client: StoredClient): string | null => caseOf(client.query)?.kvk ?? null;
export const clientName = (client: StoredClient): string | null => caseOf(client.query)?.name ?? null;
const sameClient = (a: string, b: string): boolean => {
	const kvk = caseOf(a)?.kvk;
	return kvk !== undefined && kvk === caseOf(b)?.kvk;
};

export function parseStored(raw: string | null): StoredClient | null {
	if (raw === null || raw.length > MAX_STORED) return null;
	let value: unknown;
	try {
		value = JSON.parse(raw);
	} catch {
		return null;
	}
	if (typeof value !== 'object' || value === null) return null;
	const { query, saved } = value as { readonly query?: unknown; readonly saved?: unknown };
	if (typeof query !== 'string' || (saved !== null && typeof saved !== 'string')) return null;
	const canonical = clientQueryOf(query);
	return canonical === null ? null : { query: canonical, saved };
}

/** "Not saved yet": the settings differ from those last opened or saved, or were never saved. */
export const unsaved = (client: StoredClient): boolean => client.saved !== client.query;

/** The stored client once the Client page shows `query` (canonical), after an Open of `opened`, if any. */
export function onClientPage(stored: StoredClient | null, query: string, opened: OpenedKind | null): StoredClient {
	if (opened === 'saved') return { query, saved: query };
	if (opened === 'new') return { query, saved: null };
	return stored !== null && sameClient(stored.query, query) ? { query, saved: stored.saved } : { query, saved: null };
}

export const afterSave = (client: StoredClient): StoredClient => ({ ...client, saved: client.query });

/**
 * The stored client once the Valuation page shows `valuationQuery` (from `valuationHref`), or null when the store
 * stays as it is: no client, another case, no case, or nothing changed. `from` is kept. When the page could not load
 * the industry list (`industryChecked` false) it dropped the industry, so the stored one is kept.
 */
export function onValuationPage(
	stored: StoredClient | null,
	valuationQuery: string,
	industryChecked: boolean
): StoredClient | null {
	if (stored === null || !sameClient(stored.query, valuationQuery)) return null;
	const before = new URLSearchParams(stored.query);
	const sp = new URLSearchParams(valuationQuery);
	const industry = before.get('industry');
	if (!industryChecked && !sp.has('industry') && industry !== null) sp.set('industry', industry);
	sp.delete('from');
	const from = parseIndustryFrom(before.get('from'));
	if (from) sp.set('from', from);
	const query = clientQueryOf(sp.toString());
	return query === null || query === stored.query ? null : { query, saved: stored.saved };
}

/** Use for client: the industry picked on /industries becomes the client's; the Valuation page asks for a reason again. */
export function useIndustry(client: StoredClient, industry: string): StoredClient {
	const sp = new URLSearchParams(client.query);
	sp.set('industry', industry);
	sp.delete('why');
	sp.set('from', 'industries');
	return { query: clientQueryOf(sp.toString()) ?? client.query, saved: client.saved };
}

export const clientPageHref = (client: StoredClient): string => `${CLIENT_PATH}?${client.query}`;

export function valuationPageHref(client: StoredClient): string {
	const sp = new URLSearchParams(client.query);
	sp.delete('from');
	return `${VALUATION_PATH}?${sp.toString()}`;
}

export type ClientStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

// `globalThis.sessionStorage` is undefined on the server; the try blocks turn that, private mode and a full store into
// "no client"
const tabStorage = (): ClientStorage => globalThis.sessionStorage;

export function loadClient(storage: ClientStorage = tabStorage()): StoredClient | null {
	try {
		return parseStored(storage.getItem(CLIENT_STORAGE_KEY));
	} catch {
		return null;
	}
}

export function storeClient(client: StoredClient, storage: ClientStorage = tabStorage()): void {
	try {
		storage.setItem(CLIENT_STORAGE_KEY, JSON.stringify(client));
	} catch {
		// the client stays in the page address; only the carrying between pages is lost
	}
}

export function forgetClient(storage: ClientStorage = tabStorage()): void {
	try {
		storage.removeItem(CLIENT_STORAGE_KEY);
	} catch {
		// nothing stored, or storage blocked: nothing to forget
	}
}
```

If lint objects to `globalThis.sessionStorage` typing (it is typed as always present), keep the function and the try blocks; they are the guard. Do not add `!`.

- [ ] **Step 5: Run the tests and see them pass**

Run: `corepack pnpm exec vitest run src/lib/client/`
Expected: PASS, including the existing `view.test.ts`.

- [ ] **Step 6: Check, lint, format and docs**

Run: `corepack pnpm run check && corepack pnpm run lint && corepack pnpm run format:check && corepack pnpm run docs`
Expected: 0 errors; docs with no warnings (`ClientStorage` and `StoredClient` are exported, so TypeDoc does not warn).

- [ ] **Step 7: Commit**

```bash
git add src/lib/client/session.ts src/lib/client/session.test.ts src/lib/client/view.ts
git commit -m "client: session.ts keeps the open client in the tab, as pure rules"
```

---

### Task 2: `mayUseClient`: may this person use the Client page

**Files:**
- Modify: `src/app.d.ts` (Locals), `src/hooks.server.ts`, `src/routes/+layout.server.ts`
- Test: `src/hooks.server.test.ts`. If a test of the root layout loader exists, extend it too.

**Interfaces:**
- Produces:
  - `locals.mayUseClient: boolean`, true when a signed-in person's `PAGE_ACCESS` or admin status grants `/financials/client`, whatever page they are on;
  - root layout data `mayUseClient: boolean`, equal to `locals.mayUseClient && locals.interactive`, so a cached public copy never carries it.

  Task 5 reads `data.mayUseClient`. PR 4's top-bar Client entry will read it too.

- [ ] **Step 1: Write the failing tests**

In `src/hooks.server.test.ts`:
- Add `mayUseClient?: boolean;` to the local `Locals` type.
- Every `expect(locals).toEqual({ authed, interactive, denied, admin })` gets the new field. There are five, so run `grep -n "toEqual({ authed" src/hooks.server.test.ts` to find them. The value is `true` where a person is signed in under the default `PAGE_ACCESS` (`person@example.test=*`), and `false` without a valid session.
- Add these tests to the `handle: page access (ADR-015)` describe block:

```ts
	it('says whether the person may use the Client page, on any page', async () => {
		env.PAGE_ACCESS = 'person@example.test=/industries';
		expect((await run('/industries', { cookies: await signedIn() })).locals.mayUseClient).toBe(false);
		env.PAGE_ACCESS = 'person@example.test=/industries,/financials/client';
		expect((await run('/industries', { cookies: await signedIn() })).locals.mayUseClient).toBe(true);
		env.PAGE_ACCESS = undefined;
		env.ADMIN_EMAILS = 'person@example.test';
		expect((await run('/industries', { cookies: await signedIn() })).locals.mayUseClient).toBe(true);
	});

	it('never lets an anonymous visitor use the Client page', async () => {
		expect((await run('/industries')).locals.mayUseClient).toBe(false);
	});
```

- [ ] **Step 2: Run them to see them fail**

Run: `corepack pnpm exec vitest run src/hooks.server.test.ts`
Expected: FAIL, `mayUseClient` is undefined.

- [ ] **Step 3: Implement**

`src/app.d.ts`, in `Locals` after `admin`:

```ts
			/** true when the signed-in person may use the Client page (ADR-017), whatever page this is: for Use for client */
			mayUseClient: boolean;
```

`src/hooks.server.ts`, after `event.locals.admin = …`:

```ts
	// Use for client on /industries (and PR 4's top bar) needs to know this on other pages; the route is fixed, so the
	// raw URL plays no part
	event.locals.mayUseClient = email !== null && mayUse(email, CLIENT_ROUTE, admins, rules);
```

Declare `const CLIENT_ROUTE = '/financials/client';` near the top of hooks, with a comment that it is the Client page's route, as in `ACCESS_PAGES`. Hooks should not import the client view module.

`src/routes/+layout.server.ts`:

```ts
// `admin` and `mayUseClient` only on an interactive request: those are never cached, so neither the Settings link nor
// Use for client can reach the cached public copy that anonymous visitors get.
export const load: LayoutServerLoad = ({ locals }) => ({
	interactive: locals.interactive,
	admin: locals.admin && locals.interactive,
	mayUseClient: locals.mayUseClient && locals.interactive
});
```

Other code builds a `Locals` object, such as route tests that construct `locals`. If svelte-check reports one missing `mayUseClient`, add `mayUseClient: false` there. Run `grep -rn "admin: false" src --include=*.test.ts` to find them.

- [ ] **Step 4: Run the tests and see them pass**

Run: `corepack pnpm exec vitest run src/hooks.server.test.ts && corepack pnpm run check`
Expected: PASS; 0 errors.

- [ ] **Step 5: Commit**

```bash
git add src/app.d.ts src/hooks.server.ts src/hooks.server.test.ts src/routes/+layout.server.ts
git add -u src
git commit -m "access: mayUseClient says whether a person may use the Client page"
```

---

### Task 3: The Client page keeps the client in the tab

**Files:**
- Modify: `src/routes/financials/client/+page.server.ts` (the `opened` marker)
- Test: `src/routes/financials/client/page.server.test.ts`
- Modify: `src/routes/financials/client/+page.svelte`
- Modify: `e2e/smoke.spec.ts` (the existing client test)

**Interfaces:**
- Consumes, from Task 1:
  - `OPENED_PARAM`, `parseOpened`, `clientQueryOf`;
  - `onClientPage`, `afterSave`, `unsaved`;
  - `loadClient`, `storeClient`, `forgetClient`;
  - `clientPageHref`, `type StoredClient`.
- Consumes: `forgetOpened` from `#lib/client/opened`; `CLIENT_PATH` from `#lib/client/view`.
- Produces: the page's visible texts "Not saved yet" and "Close client", which Task 6's e2e uses.

- [ ] **Step 1: Write the failing route tests**

In `page.server.test.ts`, extend the existing tests that check the Open redirect:
- Opening a saved client PDF redirects with `opened=saved`: `expect(url.searchParams.get('opened')).toBe('saved')`.
- Opening a plain extract redirects with `opened=new`.
- The `dataError` failure's `freshHref` contains `opened=new`.

Use the file's existing `locationOf` helper.

- [ ] **Step 2: Run them to see them fail**

Run: `corepack pnpm exec vitest run src/routes/financials/client/`
Expected: FAIL on the three new expectations.

- [ ] **Step 3: Add the marker on the server**

In `+page.server.ts`, import `OPENED_PARAM` from `#lib/client/session`. Add the marker to the saved redirect, to `freshClient` and to the fresh redirect:

```ts
/** A new client from the extract: as the Valuation page's KvK upload starts a case. Marked as newly opened. */
const freshClient = (extract: Parameters<typeof startCase>[1]): string =>
	`${clientHref(
		startCase(crosswalkData, extract, parseValuationNav(new URLSearchParams(), [], companyData.countries)),
		'kvk'
	)}&${OPENED_PARAM}=new`;
```

and

```ts
			redirect(303, `${clientHref(nav, opened.file.industryFrom)}&${OPENED_PARAM}=saved`);
```

The loader ignores the parameter. `caseKvkOf` in `keepOpened` still reads the case from the redirect.

- [ ] **Step 4: Run the route tests and see them pass**

Run: `corepack pnpm exec vitest run src/routes/financials/client/`
Expected: PASS.

- [ ] **Step 5: Wire the page to the stored client**

In `+page.svelte`:

1. Imports:
   - `goto` from `$app/navigation`;
   - `forgetOpened` alongside `openedFor` and `rememberOpened`;
   - `CLIENT_PATH` from `#lib/client/view`;
   - from `#lib/client/session`: `OPENED_PARAM`, `afterSave`, `clientPageHref`, `clientQueryOf`, `forgetClient`, `loadClient`, `onClientPage`, `parseOpened`, `storeClient`, `unsaved`, `type StoredClient`.

2. State and the sync effect, after the existing `hydrated` block:

```ts
	// the client this tab carries between pages (session.ts); null until the browser has read it
	let stored = $state<StoredClient | null>(null);
	const notSaved = $derived(stored !== null && unsaved(stored));

	// Browser only: an $effect never runs on the server. The address is the truth: its client is stored. A bare
	// address goes to the stored client, and the opened marker sets the "not saved yet" baseline once and is dropped.
	$effect(() => {
		const query = clientQueryOf(page.url.search);
		const current = loadClient();
		if (query === null) {
			stored = null;
			if (current !== null) void goto(clientPageHref(current), { replaceState: true });
			return;
		}
		const next = onClientPage(current, query, parseOpened(page.url.searchParams.get(OPENED_PARAM)));
		storeClient(next);
		stored = next;
		if (page.url.searchParams.has(OPENED_PARAM))
			void goto(clientPageHref(next), { replaceState: true, noScroll: true, keepFocus: true });
	});

	/** Close client: forget the stored client and the kept PDF; the link then opens the empty Client page. */
	function closeClient(): void {
		forgetClient();
		forgetOpened();
	}
```

3. In `save()`, after `if (saved.ok) download(saved.bytes, saved.name);`, record the new baseline:

```ts
			if (saved.ok) {
				download(saved.bytes, saved.name);
				if (stored !== null) {
					stored = afterSave(stored);
					storeClient(stored);
				}
			}
```

and change the `else` accordingly: `else saveMessage = saved.error;` stays for the failure branch.

4. Markup, right after `<h2>Summary</h2>`:

```svelte
				{#if notSaved}
					<p class="unsaved" role="status">Not saved yet: Save client keeps these settings in the PDF.</p>
				{/if}
```

and after the `Change these on the Valuation page` paragraph:

```svelte
				<p><a href={CLIENT_PATH} onclick={closeClient}>Close client</a></p>
```

Without JavaScript the link just opens the empty page. Style `.unsaved` with the page's existing note or callout tokens; do not add new colours. Use `Callout` if it fits better.

5. Run `svelte-autofixer` on the file until it reports nothing. Check in the Svelte MCP docs (`$app/navigation` `goto`) that `replaceState`, `noScroll` and `keepFocus` are the option names in SvelteKit 3.

- [ ] **Step 6: Update the existing e2e test**

The test `a client opens from a KvK extract, saves into the PDF and reopens with its settings` goes to `/financials/client` before reopening the saved file. That bare address now redirects to the stored client, and the button there reads "Open another client". Before the reopen:
- click `Close client`;
- check the heading is `Client`;
- continue as before.

After the Save download, assert that `Not saved yet` is not visible. Before the Save, after `&peer=MSFT`, assert that it is visible. The test opened a fresh extract, so it is unsaved anyway.

- [ ] **Step 7: Run the checks and the client e2e tests**

Run:
- `corepack pnpm run check && corepack pnpm run lint && corepack pnpm run format:check && corepack pnpm exec vitest run src/routes/financials/client/`
- `corepack pnpm run build`
- with the shim on `PATH`: `corepack pnpm exec playwright test -g "client"`

Expected: 0 errors; PASS; both client e2e tests pass.

- [ ] **Step 8: Commit**

```bash
git add src/routes/financials/client e2e/smoke.spec.ts
git commit -m "client: the Client page keeps the client in the tab, marks it not saved yet, and can close it"
```

---

### Task 4: The Valuation page updates the stored client and links back

**Files:**
- Modify: `src/routes/financials/valuation/+page.svelte`

**Interfaces:**
- Consumes, from Task 1: `loadClient`, `storeClient`, `onValuationPage`, `kvkOf`, `clientPageHref`.
- Produces: the link text "Back to the client", which Task 6's e2e uses.

- [ ] **Step 1: Wire the page**

Import from `#lib/client/session`: `clientPageHref`, `kvkOf`, `loadClient`, `onValuationPage`, `storeClient`. Then add to the script:

```ts
	// The open client (session.ts): this page updates it when it shows the same case, and links back to it.
	// Browser only (an $effect never runs on the server); a locked page changes nothing.
	let backToClient = $state<string | null>(null);
	$effect(() => {
		const caseKvk = nav.case?.kvk ?? null;
		const stored = loadClient();
		if (view.state === 'locked' || caseKvk === null || stored === null || kvkOf(stored) !== caseKvk) {
			backToClient = null;
			return;
		}
		// an empty industry list means it could not be loaded, so an industry the page dropped stays in the client
		const next = onValuationPage(stored, valuationHref(nav).split('?')[1] ?? '', data.industries.length > 0);
		if (next !== null) storeClient(next);
		backToClient = clientPageHref(next ?? stored);
	});
```

In the markup, inside the `{#if nav.case && data.caseView}` block right after `<CaseBar … />`:

```svelte
				{#if backToClient}<p class="client-link"><a href={backToClient}>Back to the client</a></p>{/if}
```

Run `svelte-autofixer` until it reports nothing.

- [ ] **Step 2: Check**

Run: `corepack pnpm run check && corepack pnpm run lint && corepack pnpm run format:check && corepack pnpm exec vitest run src/routes/financials/valuation/`
Expected: 0 errors; PASS (the route's server tests do not change).

- [ ] **Step 3: Commit**

```bash
git add src/routes/financials/valuation/+page.svelte
git commit -m "valuation: keep the open client up to date and link back to it"
```

---

### Task 5: Use for client on /industries

**Files:**
- Modify: `src/routes/(explore)/industries/+page.svelte`

**Interfaces:**
- Consumes:
  - `data.mayUseClient` (Task 2, from the root layout through `PageProps`);
  - from Task 1: `loadClient`, `storeClient`, `useIndustry`, `clientName`, `valuationPageHref`, `type StoredClient`.
- Produces: a link named `Use <industry> for <client name>`, which Task 6's e2e uses.

- [ ] **Step 1: Wire the page**

Import from `#lib/client/session`: `clientName`, `loadClient`, `storeClient`, `useIndustry`, `valuationPageHref`, `type StoredClient`. Then add to the script:

```ts
	// Use for client (ADR-017): only for a signed-in person who may use the Client page (never on the cached copy) and
	// only in the browser once the tab's stored client is read, with exactly one industry selected
	let useForClient = $state<{ readonly name: string; readonly href: string; readonly next: StoredClient } | null>(null);
	$effect(() => {
		const picked = data.nav.industries.length === 1 ? data.nav.industries[0] : undefined;
		const stored = data.mayUseClient && picked !== undefined ? loadClient() : null;
		const name = stored === null ? null : clientName(stored);
		if (stored === null || name === null || picked === undefined) {
			useForClient = null;
			return;
		}
		const next = useIndustry(stored, picked);
		useForClient = { name, href: valuationPageHref(next), next };
	});
```

Markup, right after `{#if data.interactive}<SelectionBar {chips} {clearHref} />{/if}`:

```svelte
	{#if useForClient}
		<p class="use-for-client">
			<a href={useForClient.href} onclick={() => storeClient(useForClient.next)}
				>Use {data.nav.industries[0]} for {useForClient.name}</a
			>
		</p>
	{/if}
```

The `onclick` closure reads `useForClient`, which TypeScript may see as possibly null. Capture it in a `{@const}` or a local handler to avoid a non-null assertion. Show the industry from `useForClient`: add `industry: picked` to the state object and use `useForClient.industry` rather than indexing `data.nav.industries`. Run `svelte-autofixer` until it reports nothing.

- [ ] **Step 2: Confirm the public page is unchanged**

Run: `corepack pnpm exec vitest run "src/routes/(explore)/industries/"`
Expected: PASS. Nothing changed in the loader, `SIZE_PARAMS` or `ISR_ALLOW_QUERY`. Confirm this with `git diff --stat`: only `+page.svelte` changed under the route.

- [ ] **Step 3: Check and commit**

Run: `corepack pnpm run check && corepack pnpm run lint && corepack pnpm run format:check`

```bash
git add "src/routes/(explore)/industries/+page.svelte"
git commit -m "industries: Use for client sets the open client's industry and opens Valuation"
```

---

### Task 6: e2e across pages, docs, full checks

**Files:**
- Modify: `e2e/smoke.spec.ts`
- Modify: `docs/adr/0017-client-files.md`, `docs/financials.md` (Client section), `AGENTS.md` (the Client page bullet; CLAUDE.md is a symlink to it)
- Modify: `docs/superpowers/specs/2026-12-06-client-files-design.md`

- [ ] **Step 1: Write the e2e tests**

In `e2e/smoke.spec.ts`, beside the client tests, reuse `logIn`, `textPdf`, `watchErrors` and `expectAccessible` as those tests do:

```ts
test('the open client goes along to Valuation and Industries and comes back changed', async ({ page }) => {
	const errors = watchErrors(page);
	await logIn(page);
	await page.goto('/financials/client');
	const extract = await textPdf([
		'Uittreksel Handelsregister Kamer van Koophandel',
		'KvK-nummer 12345678',
		'Statutaire naam E2E B.V.',
		'SBI-code: 6201 - Ontwikkelen, produceren en uitgeven van software'
	]);
	await page
		.getByLabel('Client PDF or KvK extract')
		.setInputFiles({ name: 'uittreksel.pdf', mimeType: 'application/pdf', buffer: Buffer.from(extract) });
	await page.getByRole('button', { name: 'Open client' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('E2E B.V.');
	await expect(page).not.toHaveURL(/opened=/);

	// Industries: Use for client sets the industry and opens Valuation with it
	await page.goto('/industries?industry=Advertising');
	await page.getByRole('link', { name: 'Use Advertising for E2E B.V.' }).click();
	await expect(page).toHaveURL(/\/financials\/valuation\?.*industry=Advertising/);
	await expectAccessible(page);

	// back on the Client page, the new industry is there, chosen on Industries, and not saved yet
	await page.getByRole('link', { name: 'Back to the client' }).click();
	await expect(page.getByText('Advertising, picked on Industries')).toBeVisible();
	await expect(page.getByText('Not saved yet')).toBeVisible();

	// a bare Client address goes to the open client; Close client empties it
	await page.goto('/financials/client');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('E2E B.V.');
	await page.getByRole('link', { name: 'Close client' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Client');
	await page.goto('/industries?industry=Advertising');
	await expect(page.getByRole('link', { name: /^Use .* for / })).toHaveCount(0);
	expect(errors).toEqual([]);
});

test('an anonymous visitor never sees Use for client', async ({ page }) => {
	await page.goto('/industries?industry=Advertising');
	await expect(page.getByRole('link', { name: /^Use .* for / })).toHaveCount(0);
});
```

If the summary wording differs (for example "Advertising, picked on Industries"), match what Task 3 renders. It comes from `INDUSTRY_FROM_LABEL`. If `Advertising` is not in the P/E workbook used by the e2e build, the summary shows "Advertising (no longer available), picked on Industries". In that case assert with a regex on `Advertising` and `picked on Industries`.

- [ ] **Step 2: Run them**

Run: `corepack pnpm run build`, then with the shim on `PATH`: `corepack pnpm exec playwright test -g "client|Use for client"`
Expected: PASS.

- [ ] **Step 3: Docs**

- `docs/adr/0017-client-files.md`: add a section "Across pages (PR 3)" covering:
  - the tab's `sessionStorage` holds `{ query, saved }`;
  - the address is the truth, and a bare Client address goes to the stored client;
  - Valuation updates the stored client for the same KvK number only;
  - Use for client appears only for people who may use the Client page, only in the browser, and never on the cached copy of /industries;
  - "Not saved yet" and its baseline;
  - Close client;
  - known limits: logout does not clear the tab's stored client (the pages that show it are closed after logout), and peer-screen ticks are not saved yet.
- `docs/financials.md`, Client section: one paragraph on carrying the client, Back to the client, Use for client, Not saved yet and Close client.
- `AGENTS.md`, the Client page bullet: add "the open client is kept in the tab's `sessionStorage` (`client/session.ts`) and carried to Valuation and /industries (Use for client, shown only to people who may use the Client page, never on the cached copy)".
- Spec:
  - in the status line, add "PR 2 (Client page) merged; PR 3 (across pages) implemented";
  - change the Encoding sentence "The peer-screen ticks join once PR 3 puts them in the URL." to "The peer-screen ticks join once a later PR puts them in the URL (deferred from PR 3: they need new Valuation query fields).".

- [ ] **Step 4: Run every CI check**

Run, each must exit 0:

```bash
corepack pnpm install --frozen-lockfile
corepack pnpm run check:ts-only
corepack pnpm run check
corepack pnpm run lint
corepack pnpm run format:check
corepack pnpm run test:coverage
corepack pnpm run docs
corepack pnpm run build
corepack pnpm run test:e2e
```

- [ ] **Step 5: Commit**

```bash
git add e2e/smoke.spec.ts docs/adr/0017-client-files.md docs/financials.md AGENTS.md docs/superpowers/specs/2026-12-06-client-files-design.md
git commit -m "docs: the client across pages; e2e for Use for client and Close client"
```

## Not in this PR

- Peer-screen ticks in the URL (Ruling 10).
- Client in the top bar and its side menu (PR 4, #110). It will use `data.mayUseClient` and `clientPageHref(loadClient())`.
- Clearing the stored client at logout (Ruling 11).
