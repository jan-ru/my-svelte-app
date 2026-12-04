import { describe, expect, it } from 'vitest';
import {
	FMP_SUPPORTS_TTM,
	PROVIDERS,
	effectivePeriod,
	isUsListing,
	notOfferedMessage,
	offeredSources,
	parseSource,
	periodAvailable,
	providersOf,
	resolveSource,
	sourceCan,
	sourceKeyName,
	sourceLabel
} from './source';

describe('isUsListing', () => {
	it('treats tickers without a dot as US, including dashed share classes', () => {
		expect(isUsListing('AAPL')).toBe(true);
		expect(isUsListing('BRK-B')).toBe(true);
		expect(isUsListing('')).toBe(true);
	});
	it('treats a dot suffix as an exchange suffix', () => {
		for (const s of ['ABN.AS', 'SAP.DE', '7203.T']) expect(isUsListing(s), s).toBe(false);
	});
});

describe('parseSource', () => {
	it('accepts the three sources and ignores everything else', () => {
		expect(parseSource('fmp')).toBe('fmp');
		expect(parseSource('yahoo')).toBe('yahoo');
		expect(parseSource('eulerpool')).toBe('eulerpool');
		expect(parseSource('YAHOO')).toBeUndefined();
		expect(parseSource('bloomberg')).toBeUndefined();
		expect(parseSource(null)).toBeUndefined();
	});
});

describe('resolveSource', () => {
	it('uses FMP for US tickers unless Yahoo is requested', () => {
		expect(resolveSource(undefined, 'AAPL')).toBe('fmp');
		expect(resolveSource('fmp', 'AAPL')).toBe('fmp');
		expect(resolveSource('yahoo', 'AAPL')).toBe('yahoo');
	});
	it('forces Yahoo for non-US tickers, whatever was requested', () => {
		expect(resolveSource(undefined, 'ABN.AS')).toBe('yahoo');
		expect(resolveSource('fmp', 'ABN.AS')).toBe('yahoo');
		expect(resolveSource('yahoo', 'ABN.AS')).toBe('yahoo');
	});
});

describe('resolveSource with Eulerpool', () => {
	it('serves any ticker, US or not, but only when it is asked for', () => {
		expect(resolveSource('eulerpool', 'AAPL')).toBe('eulerpool');
		expect(resolveSource('eulerpool', 'ABN.AS')).toBe('eulerpool');
		expect(resolveSource(undefined, 'AAPL')).toBe('fmp');
		expect(resolveSource(undefined, 'ABN.AS')).toBe('yahoo');
	});
});

describe('sourceKeyName and sourceLabel', () => {
	it('names the environment variable of each key, and none for Yahoo', () => {
		expect(sourceKeyName('fmp')).toBe('FMP_API_KEY');
		expect(sourceKeyName('eulerpool')).toBe('EULERPOOL_API_KEY');
		expect(sourceKeyName('yahoo')).toBeNull();
		expect(sourceLabel('eulerpool')).toBe('Eulerpool');
	});
});

describe('periods', () => {
	it('keeps TTM unavailable for FMP while the plan lacks it, and available for Yahoo', () => {
		expect(FMP_SUPPORTS_TTM).toBe(false);
		expect(periodAvailable('fmp', 'ttm')).toBe(false);
		expect(periodAvailable('yahoo', 'ttm')).toBe(true);
		expect(periodAvailable('fmp', 'annual')).toBe(true);
		expect(periodAvailable('yahoo', 'annual')).toBe(true);
	});
	it('offers Eulerpool annual statements only', () => {
		expect(periodAvailable('eulerpool', 'annual')).toBe(true);
		expect(periodAvailable('eulerpool', 'ttm')).toBe(false);
		expect(effectivePeriod('eulerpool', 'ttm')).toBe('annual');
	});
	it('turns an unavailable period into annual', () => {
		expect(effectivePeriod('fmp', 'ttm')).toBe('annual');
		expect(effectivePeriod('yahoo', 'ttm')).toBe('ttm');
		expect(effectivePeriod('fmp', 'annual')).toBe('annual');
	});
});

describe('sourceLabel', () => {
	it('names the sources for visitors', () => {
		expect(sourceLabel('fmp')).toBe('FMP');
		expect(sourceLabel('yahoo')).toBe('Yahoo Finance');
	});
});

describe('offeredSources', () => {
	it('offers FMP for a US ticker and not for a foreign one', () => {
		expect(offeredSources('AAPL').map((s) => s.id)).toContain('fmp');
		expect(offeredSources('ASML.AS').map((s) => s.id)).not.toContain('fmp');
		expect(offeredSources('ASML.AS').length).toBeGreaterThan(0);
	});
});

describe('the provider catalogue (#230)', () => {
	it('derives who serves a model from the declared models', () => {
		expect(providersOf('statement').map((p) => p.id)).toEqual(['fmp', 'yahoo', 'eulerpool']);
		expect(providersOf('news').map((p) => p.id)).toEqual(['fmp', 'yahoo']);
		expect(providersOf('supplyChain').map((p) => p.id)).toEqual(['eulerpool']);
		expect(sourceCan('yahoo', 'ratios')).toBe(false);
		expect(sourceCan('fmp', 'ratios')).toBe(true);
	});
	it('says who serves a model the source lacks, and adds "for a US ticker" only when all of them are US only', () => {
		expect(notOfferedMessage('Ratios are', 'ratios', 'yahoo')).toBe(
			'Ratios are only available from Financial Modeling Prep, not Yahoo Finance. Choose FMP for a US ticker.'
		);
		expect(notOfferedMessage('Company news is', 'news', 'eulerpool')).toBe(
			'Company news is only available from Financial Modeling Prep or Yahoo Finance, not Eulerpool. Choose FMP or Yahoo Finance.'
		);
		expect(notOfferedMessage('The supply chain is', 'supplyChain', 'fmp')).toBe(
			'The supply chain is only available from Eulerpool, not Financial Modeling Prep. Choose Eulerpool.'
		);
	});
	it('says plainly when no other source serves it', () => {
		expect(notOfferedMessage('Quality scores are', 'quality', 'eulerpool')).toBe(
			'Quality scores are not available from Eulerpool.'
		);
	});
	it('keeps the full name, the website and the US-only flag per provider', () => {
		expect(PROVIDERS.map((p) => [p.id, p.usOnly])).toEqual([
			['fmp', true],
			['yahoo', false],
			['eulerpool', false]
		]);
		for (const p of PROVIDERS) expect(p.website).toMatch(/^https:\/\//);
	});
});
