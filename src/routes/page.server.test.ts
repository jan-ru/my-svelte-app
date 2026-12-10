import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Selection } from '#lib/params';
import type { Comparison } from '#lib/server/compare';

// No network: the NYU layer is replaced by fixtures.
const nyu = vi.hoisted(() => ({
	getIndustries: vi.fn(),
	getComparison: vi.fn()
}));
vi.mock('#lib/server/compare', () => nyu);
vi.mock('$app/state', () => ({ page: { url: new URL('http://x.test/') } }));

import { DEFAULT_SELECTION } from '#lib/params';
import { render } from 'svelte/server';
import { load } from './+page.server';
import Page from './+page.svelte';
import { withoutComments } from '#lib/testing/rendered';

const INDUSTRIES = [...DEFAULT_SELECTION.industries, 'Steel', 'Banks (Regional)'];

function comparison(selection: Selection, errors: Comparison['errors'] = {}): Comparison {
	return {
		updated: '2026-01-05',
		errors,
		cells: Object.fromEntries(
			selection.multiples.map((m) => [
				m,
				Object.fromEntries(
					selection.regions.map((r) => [
						r,
						Object.fromEntries(selection.industries.map((i) => [i, { value: 10, firms: 5 }]))
					])
				)
			])
		)
	};
}

const run = async (query: string, interactive: boolean) => {
	const setHeaders = vi.fn();
	const data = (await load({
		url: new URL(`http://x.test/${query}`),
		locals: { authed: interactive, interactive },
		setHeaders
	} as unknown as Parameters<typeof load>[0])) as unknown as {
		view: { selection: Selection };
		display: 'chart' | 'table';
		loadError: string | null;
		model: unknown;
	};
	return { data, setHeaders };
};

beforeEach(() => {
	vi.clearAllMocks();
	nyu.getIndustries.mockResolvedValue(INDUSTRIES);
	nyu.getComparison.mockImplementation(async (selection: Selection) => comparison(selection));
});

describe('home loader', () => {
	it('gives anonymous visitors the default view whatever the query says', async () => {
		const plain = await run('', false);
		const asked = await run('?i=Steel&i=Banks%20(Regional)&m=pe_trailing&r=japan', false);
		expect(asked.data).toEqual(plain.data);
		expect(asked.data.view.selection).toEqual(DEFAULT_SELECTION);
		expect(nyu.getComparison.mock.calls.map(([selection]) => selection)).toEqual([
			DEFAULT_SELECTION,
			DEFAULT_SELECTION
		]);
	});

	it('lets anonymous visitors switch to the table, and only that', async () => {
		const plain = await run('', false);
		const table = await run('?v=table&i=Steel', false);
		expect(plain.data.display).toBe('chart');
		expect(table.data.display).toBe('table');
		expect(table.data.view.selection).toEqual(DEFAULT_SELECTION);
		expect({ ...table.data, display: 'chart' }).toEqual(plain.data);
	});

	it('reads the display for interactive requests too', async () => {
		const { data } = await run('?v=table&m=pe_trailing', true);
		expect(data.display).toBe('table');
		expect(data.view.selection.multiples).toEqual(['pe_trailing']);
	});

	it('caches a complete anonymous result publicly', async () => {
		const { setHeaders } = await run('', false);
		expect(setHeaders).toHaveBeenCalledWith({
			'cache-control': 'public, s-maxage=86400, stale-while-revalidate=86400'
		});
	});

	it('reads the query for interactive requests', async () => {
		const { data } = await run('?i=Steel&m=pe_trailing', true);
		expect(data.view.selection.industries).toEqual(['Steel']);
		expect(data.view.selection.multiples).toEqual(['pe_trailing']);
	});

	it('never caches a partial result', async () => {
		nyu.getComparison.mockImplementation(async (selection: Selection) =>
			comparison(selection, { 'pe_trailing:us': 'Data unavailable: x' })
		);
		const { setHeaders } = await run('', false);
		expect(setHeaders).toHaveBeenCalledWith({ 'cache-control': 'no-store' });
	});

	it('shows an error and caches nothing when the NYU list cannot be loaded', async () => {
		nyu.getIndustries.mockRejectedValue(new Error('down'));
		const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
		const { data, setHeaders } = await run('', false);
		spy.mockRestore();
		expect(data.loadError).toMatch(/could not be loaded/);
		expect(data.model).toBeNull();
		expect(setHeaders).toHaveBeenCalledWith({ 'cache-control': 'no-store' });
		expect(nyu.getComparison).not.toHaveBeenCalled();
	});
});

describe('home page', () => {
	type Renderer = (component: unknown, options: { props: unknown }) => { body: string };
	const show = async (query: string, interactive: boolean): Promise<string> => {
		const { data } = await run(query, interactive);
		const props = { data: { ...data, interactive }, params: {} };
		return withoutComments((render as unknown as Renderer)(Page, { props }).body);
	};

	it('shows the login prompt to an anonymous visitor, and the form instead when interactive', async () => {
		const anonymous = await show('', false);
		expect(anonymous).toMatch(/class="login-prompt[^"]*" role="note"/);
		expect(anonymous).toContain('href="/login?from=%2F"');
		expect(anonymous).not.toContain('<form');
		const interactive = await show('', true);
		expect(interactive).not.toContain('login-prompt');
		expect(interactive).toContain('<form method="GET"');
	});

	it('asks to pick at least one of each when the selection is empty', async () => {
		const body = await show('?m=', true);
		expect(body).toContain('Pick at least one multiple, region and industry.');
		expect(body).not.toContain('class="panel');
		expect(await show('', true)).not.toContain('Pick at least one');
	});

	it('lists each unavailable-data message once in a footnote', async () => {
		expect(await show('?m=pe_trailing&r=us', true)).not.toContain('Some data is unavailable');
		nyu.getComparison.mockImplementation(async (selection: Selection) =>
			comparison(selection, { 'pe_trailing:us': 'Data unavailable: x', 'ev_ebitda:us': 'Data unavailable: x' })
		);
		const body = await show('?m=pe_trailing&m=ev_ebitda&r=us', true);
		const footnote = /<p class="footnote[^"]*" role="status">([^<]*)<\/p>/.exec(body);
		expect(footnote?.[1]).toBe('Some data is unavailable: Data unavailable: x');
	});
});
