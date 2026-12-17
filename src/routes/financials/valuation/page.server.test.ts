import { beforeEach, describe, expect, it, vi } from 'vitest';

type Env = Record<
	| 'GOOGLE_CLIENT_ID'
	| 'GOOGLE_CLIENT_SECRET'
	| 'ALLOWED_EMAILS'
	| 'SESSION_SECRET'
	| 'ISR_BYPASS_TOKEN'
	| 'FMP_API_KEY'
	| 'EULERPOOL_API_KEY',
	string | undefined
>;
const env = vi.hoisted(
	(): Env => ({
		GOOGLE_CLIENT_ID: 'id',
		GOOGLE_CLIENT_SECRET: 'cs',
		ALLOWED_EMAILS: 'person@example.test',
		SESSION_SECRET: 's'.repeat(32),
		ISR_BYPASS_TOKEN: undefined,
		FMP_API_KEY: 'KEY',
		EULERPOOL_API_KEY: 'EKEY'
	})
);
vi.mock('$app/env/private', () => env);
vi.mock('#lib/server/valuation', () => ({ loadValuation: vi.fn(async () => ({ state: 'stub' })) }));
vi.mock('#lib/server/compare', () => ({ getIndustries: vi.fn(async () => ['Semiconductor']) }));
// the real reader, which one test replaces once: no template it accepts encodes to more than MAX_ENCODED
vi.mock('#lib/server/valuation-template', async (actual) => {
	const real = await actual<typeof import('#lib/server/valuation-template')>();
	return { ...real, readTemplate: vi.fn(real.readTemplate) };
});

import { getIndustries } from '#lib/server/compare';
import { loadValuation } from '#lib/server/valuation';
import { readTemplate, writeTemplate } from '#lib/server/valuation-template';
import { MAX_ENCODED, decodeCompany, encodeCompany } from '#lib/valuation/company';
import { actions, load } from './+page.server';
import { GET } from './template/+server';
import { BYPASS_COOKIE } from '#lib/server/access';

const run = async (query: string, authed: boolean, interactive = authed) => {
	const headers: Record<string, string> = {};
	const set = vi.fn();
	const data = await (load as unknown as (e: unknown) => Promise<Record<string, unknown>>)({
		locals: { authed, interactive },
		url: new URL(`http://x.test/financials/valuation${query}`),
		setHeaders: (h: Record<string, string>) => Object.assign(headers, h),
		cookies: { set }
	});
	return { data, headers, set };
};

beforeEach(() => {
	vi.clearAllMocks();
	env.GOOGLE_CLIENT_ID = 'id';
	env.GOOGLE_CLIENT_SECRET = 'cs';
	env.ALLOWED_EMAILS = 'person@example.test';
	env.SESSION_SECRET = 's'.repeat(32);
	env.ISR_BYPASS_TOKEN = undefined;
});

describe('valuation load', () => {
	it('gives a logged-in browser that lost the bypass cookie its cookie back, and nobody else', async () => {
		env.ISR_BYPASS_TOKEN = 't'.repeat(40);
		const lost = await run('', true, false);
		expect(lost.set).toHaveBeenCalledWith(BYPASS_COOKIE, 't'.repeat(40), expect.objectContaining({ path: '/' }));
		expect((await run('', true)).set).not.toHaveBeenCalled();
		expect((await run('', false)).set).not.toHaveBeenCalled();
	});

	it('is never cached and passes the parsed state and the key to the loader', async () => {
		const { data, headers } = await run('?symbol=asml.as&industry=Semiconductor&peer=nvda', true);
		expect(headers['cache-control']).toBe('private, no-store');
		expect(data).toMatchObject({ configured: true, industries: ['Semiconductor'], view: { state: 'stub' } });
		expect(data.nav).toMatchObject({ symbol: 'ASML.AS', industry: 'Semiconductor', peers: ['NVDA'] });
		expect(loadValuation).toHaveBeenCalledWith(
			expect.objectContaining({ authed: true, rawSymbol: 'asml.as', apiKey: 'KEY', eulerpoolKey: 'EKEY' })
		);
	});
	it('builds the peer-group screen for the chosen sector over the country set, and only then', async () => {
		const { data } = await run('?industry=Semiconductor&region=europe', true);
		const screen = data.peerScreen as { industry: string; columns: { countries: string[] }[] } | null;
		expect(screen?.industry).toBe('Semiconductor');
		const set = (data.countrySet as { countries: string[] }).countries;
		expect(screen?.columns.flatMap((c) => c.countries).every((c) => set.includes(c))).toBe(true);
		expect((await run('?region=europe', true)).data.peerScreen).toBeNull();
		expect((await run('?industry=Semiconductor', false)).data.peerScreen).toBeNull();
	});
	it('does not load the industry list for a visitor without a session', async () => {
		const { data } = await run('?industry=Semiconductor', false);
		expect(getIndustries).not.toHaveBeenCalled();
		expect(data).toMatchObject({ industries: [], nav: { industry: null } });
	});
	it('still works when the industry list fails, and reports a missing sign-in setup', async () => {
		vi.mocked(getIndustries).mockRejectedValueOnce(new Error('nyu down'));
		vi.spyOn(console, 'error').mockImplementation(() => {});
		env.ALLOWED_EMAILS = undefined;
		const { data } = await run('?industry=Semiconductor', true);
		expect(data).toMatchObject({ configured: false, industries: [], nav: { industry: null } });
	});
});

const upload = async (query: string, file: File | null, authed = true) => {
	const body = new FormData();
	if (file) body.set('file', file);
	try {
		return await (actions.upload as unknown as (e: unknown) => Promise<unknown>)({
			locals: { authed },
			request: new Request('http://x.test/financials/valuation?/upload', { method: 'POST', body }),
			url: new URL(`http://x.test/financials/valuation${query}`)
		});
	} catch (e) {
		return e;
	}
};
const xlsx = (bytes: Uint8Array<ArrayBuffer>) => new File([bytes], 'figures.xlsx');

describe('upload action', () => {
	it('refuses a visitor without a session, a missing file and an oversized one', async () => {
		expect(await upload('', xlsx(writeTemplate(2026)), false)).toMatchObject({ status: 401 });
		expect(await upload('', null)).toMatchObject({
			status: 400,
			data: { message: 'Choose a filled-in template to upload.' }
		});
		expect(await upload('', new File([new Uint8Array(1_000_001)], 'big.xlsx'))).toMatchObject({ status: 413 });
	});
	it('refuses a body that declares a large size before reading the form', async () => {
		const request = new Request('http://x.test/financials/valuation?/upload', {
			method: 'POST',
			headers: { 'content-length': '5000000' },
			body: 'x'
		});
		const formData = vi.spyOn(request, 'formData');
		const result = await (actions.upload as unknown as (e: unknown) => Promise<unknown>)({
			locals: { authed: true },
			request,
			url: new URL('http://x.test/financials/valuation')
		});
		expect(result).toMatchObject({ status: 413 });
		expect(formData).not.toHaveBeenCalled();
	});
	it('explains a template it cannot read', async () => {
		const r = await upload('', new File(['Company,\n'], 'x.csv'));
		expect(r).toMatchObject({ status: 400, data: { message: 'Fill in the company name next to "Company".' } });
	});
	it('refuses figures whose encoding is longer than MAX_ENCODED, and takes them at exactly that length', async () => {
		const template = xlsx(writeTemplate(2026));
		const read = readTemplate(new Uint8Array(await template.arrayBuffer()));
		if (!read.ok) throw new Error(read.error);
		// a name grows the encoding by 4 characters per 3 letters; find the longest that still fits
		const sized = (letters: number) => ({ ...read.figures, name: 'x'.repeat(letters) });
		let letters = 0;
		while (encodeCompany(sized(letters + 1)).length <= MAX_ENCODED) letters += 1;
		expect(encodeCompany(sized(letters)).length).toBe(MAX_ENCODED);
		vi.mocked(readTemplate).mockReturnValueOnce({ ok: true, figures: sized(letters + 1) });
		expect(await upload('', template)).toMatchObject({
			status: 400,
			data: { message: 'The template holds too many figures.' }
		});
		vi.mocked(readTemplate).mockReturnValueOnce({ ok: true, figures: sized(letters) });
		expect(await upload('', template)).toMatchObject({ status: 303 });
	});
	it('sends the figures on in the URL and keeps the rest of the page state', async () => {
		const r = (await upload(
			'?/upload&symbol=AAPL&peer=MSFT&m=ps&industry=Semiconductor',
			xlsx(writeTemplate(2026))
		)) as { status: number; location: string };
		expect(r.status).toBe(303);
		const url = new URL(r.location, 'http://x.test');
		expect(url.pathname).toBe('/financials/valuation');
		expect(url.searchParams.get('symbol')).toBeNull();
		expect(url.searchParams.getAll('peer')).toEqual(['MSFT']);
		expect(url.searchParams.get('industry')).toBe('Semiconductor');
		expect(decodeCompany(url.searchParams.get('co'))?.name).toBe('Example BV');
	});
});

describe('template download', () => {
	const get = (authed: boolean) => (GET as unknown as (e: unknown) => Response)({ locals: { authed } });
	it('serves the xlsx to a logged-in visitor, privately', () => {
		const r = get(true);
		expect(r.headers.get('content-type')).toContain('spreadsheetml');
		expect(r.headers.get('content-disposition')).toContain('valuation-template.xlsx');
		expect(r.headers.get('cache-control')).toBe('private, no-store');
	});
	it('refuses a visitor without a session', () => {
		expect(() => get(false)).toThrow();
	});
});
