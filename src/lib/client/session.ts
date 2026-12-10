// src/lib/client/session.ts
// The open client, kept in this browser tab's session storage (docs/superpowers/specs/2026-12-06-client-files-design.md,
// ADR-017), so the Client page, the Valuation page and Use for client on /industries share it. Pure functions for
// every rule, plus three storage helpers that never throw. Browser only: call the helpers from an $effect, onMount or
// an event handler, never while rendering on the server.
import { MULTIPLES } from '../catalog';
import { decodeCase } from '../valuation/case';
import { VALUATION_PATH, parseValuationNav, type ValuationNav } from '../valuation/nav';
import { CLIENT_PATH, clientQuery, parseIndustryFrom } from './view';

export const CLIENT_STORAGE_KEY = 'client';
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
/**
 * A stored value longer than this is ignored. The value holds the query twice (`query` and `saved`), each up to about
 * 9K with the longest figures (co), case, peers and reason, so a real client stays well below it.
 */
export const MAX_STORED = 65_536;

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
	return nav.case ? clientQuery(inCatalogOrder(nav), parseIndustryFrom(sp.get('from'))) : null;
}

/**
 * The multiples in catalog order. parseValuationNav gives the default list's order when `m` is absent and catalog
 * order when it is present, so sorting here makes the canonical query a fixed point.
 */
const inCatalogOrder = (nav: ValuationNav): ValuationNav => ({
	...nav,
	multiples: MULTIPLES.map((m) => m.id).filter((id) => nav.multiples.includes(id))
});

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
	if (canonical === null) return null;
	if (saved === null) return { query: canonical, saved: null };
	// `saved` is canonicalised like `query`, or a reload would call a saved client unsaved
	const savedCanonical = clientQueryOf(saved);
	return savedCanonical === null ? null : { query: canonical, saved: savedCanonical };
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

/** The Use for client link on /industries: the industry, the client's name, where it goes and the client it stores. */
export interface UseForClient {
	readonly industry: string;
	readonly name: string;
	readonly href: string;
	readonly next: StoredClient;
}

/**
 * Use for client (ADR-017): offered only to a person who may use the Client page, with exactly one industry selected
 * and a named client in the tab; null otherwise. `load` reads the tab's client, and only when the rest allows a link.
 */
export function useForClientOf(
	mayUseClient: boolean,
	industries: readonly string[],
	load: () => StoredClient | null
): UseForClient | null {
	const picked = industries.length === 1 ? industries[0] : undefined;
	const stored = mayUseClient && picked !== undefined ? load() : null;
	const name = stored === null ? null : clientName(stored);
	if (stored === null || name === null || picked === undefined) return null;
	const next = useIndustry(stored, picked);
	return { industry: picked, name, href: valuationPageHref(next), next };
}

export type ClientStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

// `globalThis.sessionStorage` is undefined on the server, and some browsers throw on reading it at all (storage
// blocked, sandboxed frame). It is read inside each try, so those cases, private mode and a full store all come out as
// "no client".
const tabStorage = (): ClientStorage => globalThis.sessionStorage;

export function loadClient(storage?: ClientStorage): StoredClient | null {
	try {
		return parseStored((storage ?? tabStorage()).getItem(CLIENT_STORAGE_KEY));
	} catch {
		return null;
	}
}

export function storeClient(client: StoredClient, storage?: ClientStorage): void {
	try {
		(storage ?? tabStorage()).setItem(CLIENT_STORAGE_KEY, JSON.stringify(client));
		announce();
	} catch {
		// the client stays in the page address; only the carrying between pages is lost
	}
}

export function forgetClient(storage?: ClientStorage): void {
	try {
		(storage ?? tabStorage()).removeItem(CLIENT_STORAGE_KEY);
		announce();
	} catch {
		// nothing stored, or storage blocked: nothing to forget
	}
}
