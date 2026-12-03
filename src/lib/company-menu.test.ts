import { describe, expect, it } from 'vitest';
import { at } from './at';
import { companyMenu } from './company-menu';
import { TABS } from './financials-nav';

describe('companyMenu', () => {
	it('lists every Financials tab, then Valuation', () => {
		const items = companyMenu({ symbol: 'AAPL', current: 'news' });
		expect(items.map((i) => i.label)).toEqual([...TABS.map((t) => t.label), 'Valuation']);
	});
	it('marks the current tab only', () => {
		const items = companyMenu({ symbol: 'AAPL', current: 'news' });
		expect(items.filter((i) => i.current).map((i) => i.label)).toEqual(['News']);
	});
	it('marks Valuation as current on the valuation page', () => {
		const items = companyMenu({ symbol: 'AAPL', current: 'valuation' });
		expect(items.filter((i) => i.current).map((i) => i.label)).toEqual(['Valuation']);
	});
	it('carries the ticker to every link', () => {
		for (const i of companyMenu({ symbol: 'ABN.AS', current: 'valuation' })) expect(i.href).toContain('symbol=ABN.AS');
	});
	it('keeps the statement, period and source of the Financials page', () => {
		const items = companyMenu({
			symbol: 'AAPL',
			current: 'financials',
			nav: { tab: 'financials', statement: 'balance', period: 'ttm', source: 'yahoo' }
		});
		expect(at(items, 0).href).toBe('/financials?symbol=AAPL&tab=financials&statement=balance&period=ttm&source=yahoo');
		expect(items.at(-1)?.href).toBe('/financials/valuation?symbol=AAPL&source=yahoo');
	});
	it('disables the tabs the source cannot show, with the reason', () => {
		const disabled = (o: Parameters<typeof companyMenu>[0]) =>
			companyMenu(o)
				.filter((i) => i.disabled !== undefined)
				.map((i) => `${i.label}: ${i.disabled ?? ''}`);
		expect(disabled({ symbol: 'AAPL', current: 'financials' })).toEqual(['Supply chain (test): Not provided by FMP']);
		expect(disabled({ symbol: 'AAPL', current: 'valuation', source: 'yahoo' })).toEqual([
			'Ratios: Not provided by Yahoo Finance',
			'Estimates: Not provided by Yahoo Finance',
			'Earnings: Not provided by Yahoo Finance',
			'Peers: Not provided by Yahoo Finance',
			'Supply chain (test): Not provided by Yahoo Finance'
		]);
		// FMP serves US tickers only, so a European ticker is shown from Yahoo Finance
		expect(disabled({ symbol: 'ABN.AS', current: 'financials' })).toHaveLength(5);
		expect(
			disabled({ symbol: 'SAP.DE', current: 'financials', source: 'eulerpool' }).map((d) => d.split(':')[0])
		).toEqual(['Ratios', 'Estimates', 'Earnings', 'Peers', 'News']);
	});
	it('keeps an open tab the source cannot show marked as current', () => {
		const ratios = companyMenu({ symbol: 'ABN.AS', current: 'ratios' }).find((i) => i.label === 'Ratios');
		expect(ratios).toMatchObject({ current: true, disabled: 'Not provided by Yahoo Finance' });
	});
	it('carries the source asked for on the Valuation page to every link', () => {
		for (const i of companyMenu({ symbol: 'AAPL', current: 'valuation', source: 'eulerpool' }))
			expect(i.href).toContain('source=eulerpool');
	});
	it('opens the tabs at their defaults and Valuation bare without a ticker', () => {
		const items = companyMenu({ symbol: '', current: 'valuation' });
		expect(at(items, 0).href).toBe('/financials?tab=financials&statement=income&period=annual');
		expect(items.at(-1)?.href).toBe('/financials/valuation');
	});
});
