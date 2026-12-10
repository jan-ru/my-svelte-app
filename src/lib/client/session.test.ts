import { describe, expect, it, vi } from 'vitest';
import { encodeCase } from '../valuation/case';
import type { KvkExtract } from '../valuation/kvk';
import { parseValuationNav, valuationHref } from '../valuation/nav';
import {
	CLIENT_CHANGED,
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
	useForClientOf,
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
// multiples in catalog order, as parseValuationNav returns them; the default list is not in catalog order
const navOf = (e: KvkExtract, industry: string | null = SOFTWARE) => ({
	...parseValuationNav(new URLSearchParams()),
	multiples: ['ev_ebitda', 'pe_trailing', 'ev_sales'],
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

	it('reads a client with the longest settings, which hold the query twice', () => {
		// co (4000) and case (3000) alone make each query about 7K, and the stored value holds query and saved
		const big = `${query}&co=${'a'.repeat(4000)}&why=${'b'.repeat(3000)}&csname=${'c'.repeat(1500)}`;
		const raw = JSON.stringify({ query: big, saved: big });
		expect(raw.length).toBeGreaterThan(16_384);
		expect(raw.length).toBeLessThan(MAX_STORED);
		expect(parseStored(raw)).not.toBeNull();
	});

	it('refuses a value just over the bound', () => {
		const pad = 'p'.repeat(MAX_STORED - JSON.stringify({ query, saved: null, pad: '' }).length + 1);
		const raw = JSON.stringify({ query, saved: null, pad });
		expect(raw.length).toBe(MAX_STORED + 1);
		expect(parseStored(raw)).toBeNull();
		const fits = JSON.stringify({ query, saved: null, pad: pad.slice(1) });
		expect(fits.length).toBe(MAX_STORED);
		expect(parseStored(fits)).not.toBeNull();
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

describe('useForClientOf', () => {
	const client: StoredClient = { query, saved: query };
	it('offers the link only to a person who may use the Client page, with one industry and a named client', () => {
		const use = useForClientOf(true, ['Advertising'], () => client);
		const next = useIndustry(client, 'Advertising');
		expect(use).toEqual({ industry: 'Advertising', name: 'Voorbeeld B.V.', href: valuationPageHref(next), next });
		expect(useForClientOf(false, ['Advertising'], () => client)).toBeNull();
		expect(useForClientOf(true, [], () => client)).toBeNull();
		expect(useForClientOf(true, ['Advertising', 'Steel'], () => client)).toBeNull();
		expect(useForClientOf(true, ['Advertising'], () => null)).toBeNull();
		expect(useForClientOf(true, ['Advertising'], () => ({ query: 'm=pe_trailing', saved: '' }))).toBeNull();
	});
	it('reads the tab only when the person and the selection allow a link', () => {
		const load = vi.fn(() => client);
		useForClientOf(false, ['Advertising'], load);
		useForClientOf(true, ['Advertising', 'Steel'], load);
		expect(load).not.toHaveBeenCalled();
		useForClientOf(true, ['Advertising'], load);
		expect(load).toHaveBeenCalledOnce();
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

describe('canonical form without m', () => {
	// an address with no `m` gets the default multiples, which are not in catalog order
	const bare = (() => {
		const sp = new URLSearchParams(query);
		sp.delete('m');
		return sp.toString();
	})();

	it('is a fixed point of clientQueryOf', () => {
		const once = clientQueryOf(bare);
		expect(once).not.toBeNull();
		expect(clientQueryOf(once ?? '')).toBe(once);
	});

	it('stays unsaved after a save and a reload when the address had no m', () => {
		const storage = memory();
		const fromBare = clientQueryOf(bare) ?? '';
		storeClient(afterSave({ query: fromBare, saved: null }), storage);
		const back = loadClient(storage);
		expect(back).not.toBeNull();
		expect(back && unsaved(back)).toBe(false);
	});

	it('canonicalises a stored saved query written from an address without m', () => {
		const raw = JSON.stringify({ query: bare, saved: bare });
		const back = parseStored(raw);
		expect(back).toEqual({ query: clientQueryOf(bare), saved: clientQueryOf(bare) });
		expect(back && unsaved(back)).toBe(false);
	});

	it('refuses a stored saved value that is not a client', () => {
		expect(parseStored(JSON.stringify({ query, saved: 'symbol=AAPL' }))).toBeNull();
	});
});

describe('storage that throws on access', () => {
	it('neither throws nor returns a client when reading the tab storage itself throws', () => {
		const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
		Object.defineProperty(globalThis, 'sessionStorage', {
			configurable: true,
			get() {
				throw new Error('SecurityError');
			}
		});
		try {
			expect(loadClient()).toBeNull();
			expect(() => {
				storeClient({ query, saved: null });
				forgetClient();
			}).not.toThrow();
		} finally {
			if (descriptor) Object.defineProperty(globalThis, 'sessionStorage', descriptor);
			else Reflect.deleteProperty(globalThis, 'sessionStorage');
		}
	});
});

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
