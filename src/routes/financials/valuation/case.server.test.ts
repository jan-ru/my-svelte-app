// Case mode (#203) on the valuation route: the KvK upload action, the case view in the loader and the case file.
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$app/env/private', () => ({
	GOOGLE_CLIENT_ID: 'id',
	GOOGLE_CLIENT_SECRET: 'cs',
	ALLOWED_EMAILS: 'person@example.test',
	SESSION_SECRET: 's'.repeat(32),
	ISR_BYPASS_TOKEN: undefined,
	FMP_API_KEY: 'KEY',
	EULERPOOL_API_KEY: 'EKEY'
}));
vi.mock('#lib/server/valuation', () => ({ loadValuation: vi.fn(async () => ({ state: 'idle' })) }));
vi.mock('#lib/server/compare', () => ({ getIndustries: vi.fn(async () => []) }));
vi.mock('#lib/server/kvk-pdf', async (importActual) => ({
	...(await importActual<typeof import('#lib/server/kvk-pdf')>()),
	readKvkPdf: vi.fn()
}));

import crosswalk from '#lib/data/crosswalk.json';
import type { Crosswalk } from '#lib/crosswalk';
import { readKvkPdf } from '#lib/server/kvk-pdf';
import { caseView, defaultSbi } from '#lib/valuation/case-view';
import type { KvkExtract } from '#lib/valuation/kvk';
import { parseValuationNav, valuationHref } from '#lib/valuation/nav';
import { actions, load } from './+page.server';
import { GET } from './case/+server';

const data: Crosswalk = crosswalk;
const extract: KvkExtract = {
	name: 'Voorbeeld Software B.V.',
	kvk: '12345678',
	activities: [
		{ code: '62010', title: 'Ontwikkelen, produceren en uitgeven van software', main: true },
		{ code: '4711', title: 'Supermarkten', main: false }
	]
};
const caseQuery = (extra: Partial<ReturnType<typeof parseValuationNav>> = {}) =>
	valuationHref({ ...parseValuationNav(new URLSearchParams('')), case: extract, ...extra }).split('?')[1] ?? '';

const kvk = async (file: File | null, authed = true, query = '') => {
	const body = new FormData();
	if (file) body.set('file', file);
	try {
		return await (actions.kvk as unknown as (e: unknown) => Promise<unknown>)({
			locals: { authed },
			request: new Request('http://x.test/financials/valuation?/kvk', { method: 'POST', body }),
			url: new URL(`http://x.test/financials/valuation?/kvk${query}`)
		});
	} catch (e) {
		return e;
	}
};
const pdf = new File(['%PDF-1.4'], 'uittreksel.pdf', { type: 'application/pdf' });

beforeEach(() => {
	vi.mocked(readKvkPdf).mockReset();
});

describe('KvK upload action', () => {
	it('refuses a visitor without a session and a missing file, without reading anything', async () => {
		expect(await kvk(pdf, false)).toMatchObject({ status: 401 });
		expect(await kvk(null)).toMatchObject({ status: 400, data: { message: 'Choose a KvK extract to upload.' } });
		expect(readKvkPdf).not.toHaveBeenCalled();
	});
	it('refuses a body that declares a large size before reading the form', async () => {
		const request = new Request('http://x.test/financials/valuation?/kvk', {
			method: 'POST',
			headers: { 'content-length': '50000000' },
			body: 'x'
		});
		const formData = vi.spyOn(request, 'formData');
		const result = await (actions.kvk as unknown as (e: unknown) => Promise<unknown>)({
			locals: { authed: true },
			request,
			url: new URL('http://x.test/financials/valuation')
		});
		expect(result).toMatchObject({ status: 413 });
		expect(formData).not.toHaveBeenCalled();
	});
	it('shows the reader’s message when the extract cannot be read', async () => {
		vi.mocked(readKvkPdf).mockResolvedValue({ ok: false, error: 'No SBI code was found on the extract.' });
		expect(await kvk(pdf)).toMatchObject({ status: 400, data: { message: 'No SBI code was found on the extract.' } });
	});
	it('starts a case in the URL: the main activity’s classes, the suggested sector and Europe, keeping the rest', async () => {
		vi.mocked(readKvkPdf).mockResolvedValue({ ok: true, extract });
		const r = (await kvk(pdf, true, '&peer=MSFT&m=ps&symbol=AAPL')) as { status: number; location: string };
		expect(r.status).toBe(303);
		const nav = parseValuationNav(new URL(r.location, 'http://x.test').searchParams, [
			caseView(data, extract, { sbi: null, industry: null, why: '' }).suggested ?? ''
		]);
		expect(nav.case).toEqual(extract);
		expect(nav.sbi).toEqual(defaultSbi(data, extract));
		expect(nav.sbi?.length).toBeGreaterThan(0);
		expect(nav.industry).toBe(caseView(data, extract, { sbi: null, industry: null, why: '' }).suggested);
		expect([nav.region, nav.symbol, nav.peers, nav.multiples]).toEqual(['europe', '', ['MSFT'], ['ps']]);
	});
});

describe('case view in the loader', () => {
	const run = async (query: string, authed: boolean) =>
		(await (load as unknown as (e: unknown) => Promise<Record<string, unknown>>)({
			locals: { authed, interactive: authed },
			url: new URL(`http://x.test/financials/valuation?${query}`),
			setHeaders: vi.fn(),
			cookies: { set: vi.fn() }
		})) as { caseView: ReturnType<typeof caseView> | null };
	it('maps the case’s activities for a logged-in visitor, and shows nothing to anyone else', async () => {
		const view = (await run(caseQuery(), true)).caseView;
		expect(view?.activities[0]?.version).toBe('2008');
		expect(view?.included.length).toBeGreaterThan(0);
		expect(view?.suggested).not.toBeNull();
		expect((await run(caseQuery(), false)).caseView).toBeNull();
		expect((await run('', true)).caseView).toBeNull();
	});
});

describe('case file', () => {
	const get = (query: string, authed = true) =>
		(GET as unknown as (e: unknown) => Response)({
			locals: { authed },
			url: new URL(`http://x.test/financials/valuation/case?${query}`)
		});
	it('serves the case as Markdown to a logged-in visitor, privately, named by the KvK number', async () => {
		const r = get(caseQuery({ why: 'Mostly consulting', industry: 'Information Services' }));
		expect(r.headers.get('content-type')).toBe('text/markdown; charset=utf-8');
		expect(r.headers.get('content-disposition')).toBe('attachment; filename="case-12345678.md"');
		expect(r.headers.get('cache-control')).toBe('private, no-store');
		const text = await r.text();
		expect(text).toContain('# Case: Voorbeeld Software B.V.');
		expect(text).toContain('- Sector: Information Services');
		expect(text).toContain('Mostly consulting');
		expect(text).toContain('- Damodaran region: Global');
	});
	it('refuses a visitor without a session, and a query without a case', () => {
		expect(() => get(caseQuery(), false)).toThrow();
		expect(() => get('symbol=AAPL')).toThrow();
	});
});
