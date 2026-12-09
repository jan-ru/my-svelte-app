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
		expect(industriesHref(client)).toBe(
			`${INDUSTRIES_PATH}?${new URLSearchParams([['industry', SOFTWARE]]).toString()}`
		);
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
		const current = clientMenu(client, pathname)
			?.items.filter((i) => i.current)
			.map((i) => i.label);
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
