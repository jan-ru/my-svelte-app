import { describe, expect, it } from 'vitest';
import { TAB_NEEDS } from '../../financials-nav';
import { MODELS, PROVIDERS, providersOf, type Model, type ModelsOf } from '../../source';
import { VIEW_MODELS, fetchersOf } from '../financial-sources';
import { insightFetchers } from '../insight';
import { SourceError } from '../source-error';
import { MODEL_CHECKS, OPERATION, type ProviderBinding } from './models';
import { BINDINGS, MODEL_TTL_MS, cacheKeyOf, registry, shapeChecked } from './registry';
import { yahooProvider } from './yahoo';

const sorted = (list: readonly string[]) => [...list].sort();

describe('registration: what each provider declares is what it implements', () => {
	for (const provider of PROVIDERS) {
		it(`${provider.id}: its binding and its registered fetchers serve exactly its declared models`, () => {
			expect(BINDINGS[provider.id].source).toBe(provider.id);
			expect(sorted(Object.keys(BINDINGS[provider.id].fetchers))).toEqual(sorted(provider.models));
			expect(sorted(Object.keys(registry[provider.id]))).toEqual(sorted(provider.models));
		});
		it(`${provider.id}: the views get its declared view models, and every source serves the base models`, () => {
			const declared = provider.models as readonly Model[];
			expect(sorted(Object.keys(fetchersOf(provider.id)))).toEqual(
				sorted(VIEW_MODELS.filter((m) => declared.includes(m)))
			);
			for (const base of ['statement', 'profile', 'prices'] as const) expect(declared).toContain(base);
		});
	}
	it('every model has a provider, a cache lifetime and an event name in snake_case', () => {
		for (const model of MODELS) {
			expect(providersOf(model).length).toBeGreaterThan(0);
			expect(MODEL_TTL_MS[model]).toBeGreaterThan(0);
			expect(OPERATION[model]).toMatch(/^[a-z]+(_[a-z]+)*$/);
		}
	});
	it('every model a tab needs is served by some provider', () => {
		for (const model of Object.values(TAB_NEEDS)) expect(providersOf(model).length).toBeGreaterThan(0);
	});
	it("Eulerpool's fair value and quality score come from the registry", () => {
		expect(insightFetchers.fairValue).toBe(registry.eulerpool.fairValue);
		expect(insightFetchers.quality).toBe(registry.eulerpool.quality);
	});
});

describe('the binding type (checked by svelte-check, which runs over the tests)', () => {
	it('refuses a model the provider does not declare, and a declared model left out', () => {
		const extra: ProviderBinding<'yahoo', ModelsOf<'yahoo'>> = {
			source: 'yahoo',
			fetchers: {
				...yahooProvider.fetchers,
				// @ts-expect-error -- Yahoo does not declare ratios, so binding them does not compile
				ratios: async () => ({ lines: [], years: [] })
			}
		};
		const missing: ProviderBinding<'yahoo', ModelsOf<'yahoo'>> = {
			source: 'yahoo',
			// @ts-expect-error -- Yahoo declares news, so a binding without it does not compile
			fetchers: {
				statement: yahooProvider.fetchers.statement,
				profile: yahooProvider.fetchers.profile,
				prices: yahooProvider.fetchers.prices
			}
		};
		expect([extra.source, missing.source]).toEqual(['yahoo', 'yahoo']);
	});
});

describe('cacheKeyOf', () => {
	it('keys a statement by kind, ticker and period, and anything else by ticker, never by the key', () => {
		expect(cacheKeyOf('statement', ['income', 'AAPL', 'SECRET', 'ttm'])).toBe('income:AAPL:ttm');
		expect(cacheKeyOf('profile', ['AAPL', 'SECRET'])).toBe('AAPL');
	});
});

const statement = {
	lines: ['revenue'],
	years: [{ fiscalYear: '2025', date: '2025-12-31', currency: 'USD', values: { revenue: 1, ebit: null } }]
};
const profile = {
	name: 'Apple',
	exchange: null,
	exchangeShort: null,
	sector: null,
	industry: null,
	country: 'US',
	ceo: null,
	website: null,
	ipoDate: null,
	currency: 'USD',
	description: null,
	employees: null,
	price: 1,
	marketCap: null,
	beta: null
};

describe('MODEL_CHECKS', () => {
	const good: Readonly<Record<Model, unknown>> = {
		statement,
		ratios: statement,
		estimates: statement,
		earnings: statement,
		profile,
		prices: [{ date: '2025-01-02', close: 1, volume: null }],
		news: [{ title: 'T', publisher: null, date: null, text: null, url: null }],
		peers: [{ symbol: 'MSFT', name: null, price: 1, marketCap: null }],
		priceTarget: { consensus: 1, median: null, high: null, low: null },
		supplyChain: { total: 0, suppliers: 0, customers: 0, both: 0, links: [] },
		fairValue: { fairValue: 1, upside: null, currency: null },
		quality: { score: 7 }
	};
	it.each(MODELS)('%s accepts its shape', (model) => {
		expect(MODEL_CHECKS[model](good[model])).toBe(true);
	});
	it('accepts null where a source may have nothing, and an empty list', () => {
		for (const model of ['profile', 'priceTarget', 'fairValue', 'quality'] as const)
			expect(MODEL_CHECKS[model](null)).toBe(true);
		for (const model of ['prices', 'news', 'peers'] as const) expect(MODEL_CHECKS[model]([])).toBe(true);
	});
	it('refuses what drifted: a string for a number, a missing list, a raw response', () => {
		expect(MODEL_CHECKS.statement({ ...statement, years: [{ ...statement.years[0], values: { revenue: '1' } }] })).toBe(
			false
		);
		expect(MODEL_CHECKS.statement({ lines: [] })).toBe(false);
		expect(MODEL_CHECKS.profile({ ...profile, price: '1' })).toBe(false);
		expect(MODEL_CHECKS.prices([{ date: 20250102, close: 1, volume: null }])).toBe(false);
		expect(MODEL_CHECKS.news({ items: [] })).toBe(false);
		expect(MODEL_CHECKS.statement(null)).toBe(false);
		expect(MODEL_CHECKS.supplyChain({ total: 1 })).toBe(false);
	});
});

describe('shapeChecked', () => {
	it('passes a result in the shape through', async () => {
		const fetch = shapeChecked('fmp', 'profile', async (_symbol: string) => profile);
		await expect(fetch('AAPL')).resolves.toBe(profile);
	});
	it('turns a result out of shape into a SourceError without the upstream text', async () => {
		const fetch = shapeChecked('yahoo', 'news', async () => ({ error: 'https://x.test/?apikey=TOPSECRET' }));
		const error: unknown = await fetch().catch((e: unknown) => e);
		expect(error).toBeInstanceOf(SourceError);
		expect(error).toMatchObject({ kind: 'unavailable', detail: 'shape news' });
		expect(JSON.stringify(error) + String(error)).not.toContain('TOPSECRET');
	});
});
