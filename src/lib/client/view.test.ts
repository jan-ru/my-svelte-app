import { describe, expect, it } from 'vitest';
import { parseValuationNav, valuationHref } from '../valuation/nav';
import type { KvkExtract } from '../valuation/kvk';
import { CLIENT_PATH, caseKvkOf, clientHref, openAction, parseIndustryFrom } from './view';

const extract: KvkExtract = {
	name: 'Voorbeeld B.V.',
	kvk: '12345678',
	activities: [{ code: '6201', title: 'Software', main: true }]
};
const nav = { ...parseValuationNav(new URLSearchParams()), case: extract, industry: 'Software (System & Application)' };
const query = valuationHref(nav).split('?')[1] ?? '';

describe('clientHref', () => {
	it('is the Valuation query on the client path, with how the industry was chosen', () => {
		expect(clientHref(nav, 'kvk')).toBe(`${CLIENT_PATH}?${query}&from=kvk`);
		expect(clientHref(nav, null)).toBe(`${CLIENT_PATH}?${query}`);
	});

	it('round-trips through parseValuationNav', () => {
		const url = new URL(clientHref(nav, 'industries'), 'http://x.test');
		const parsed = parseValuationNav(url.searchParams, ['Software (System & Application)']);
		// the default multiples come back in the address's order, so compare them as a set
		expect({ ...parsed, multiples: [...parsed.multiples].sort() }).toEqual({
			...nav,
			multiples: [...nav.multiples].sort()
		});
		expect(parseIndustryFrom(url.searchParams.get('from'))).toBe('industries');
	});
});

describe('openAction', () => {
	it('posts to the open action and keeps the current client', () => {
		expect(openAction(nav, 'kvk')).toBe(`?/open&${query}&from=kvk`);
	});
});

describe('parseIndustryFrom', () => {
	it('accepts only the two known values', () => {
		expect(parseIndustryFrom('kvk')).toBe('kvk');
		expect(parseIndustryFrom('industries')).toBe('industries');
		expect(parseIndustryFrom('other')).toBeNull();
		expect(parseIndustryFrom(null)).toBeNull();
	});
});

describe('caseKvkOf', () => {
	it('reads the KvK number of the case in a redirect location', () => {
		expect(caseKvkOf(clientHref(nav, 'kvk'))).toBe('12345678');
	});

	it('is null without a readable case', () => {
		expect(caseKvkOf('/financials/client')).toBeNull();
		expect(caseKvkOf('/financials/client?case=broken')).toBeNull();
	});
});
