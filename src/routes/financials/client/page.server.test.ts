// The Client page (docs/superpowers/specs/2026-12-06-client-files-design.md): the Open action through the real
// pdf-lib and pdf.js paths, the private loader, and what is logged.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$app/env/private', () => ({
	GOOGLE_CLIENT_ID: 'id',
	GOOGLE_CLIENT_SECRET: 'cs',
	ALLOWED_EMAILS: 'person@example.test',
	SESSION_SECRET: 's'.repeat(32),
	ISR_BYPASS_TOKEN: undefined
}));
vi.mock('#lib/server/compare', () => ({ getIndustries: vi.fn(async () => ['Software (System & Application)']) }));
// what the page reads from SvelteKit when it is rendered on the server; the address is set per render
const at = vi.hoisted(() => ({ url: new URL('http://x.test/financials/client') }));
vi.mock('$app/state', () => ({
	page: {
		get url() {
			return at.url;
		}
	}
}));
vi.mock('$app/forms', () => ({ enhance: () => ({}) }));
vi.mock('$app/navigation', () => ({ goto: vi.fn() }));

import { serializeClientFile } from '#lib/client/file';
import { writeClientPdf } from '#lib/client/pdf-write';
import { signatureFieldCount, signedPdf, textPdf } from '#lib/client/testing/pdf';
import { getIndustries } from '#lib/server/compare';
import { configureEvents, resetEvents } from '#lib/server/events';
import { MAX_KVK_BYTES } from '#lib/server/kvk-pdf';
import { parseValuationNav } from '#lib/valuation/nav';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { render } from 'svelte/server';
import { actions, load } from './+page.server';
import Page from './+page.svelte';

const EXTRACT_LINES = [
	'Uittreksel Handelsregister Kamer van Koophandel',
	'KvK-nummer 12345678',
	'Statutaire naam Voorbeeld B.V.',
	'SBI-code: 6201 - Ontwikkelen, produceren en uitgeven van software'
];
const extract = {
	name: 'Voorbeeld B.V.',
	kvk: '12345678',
	activities: [{ code: '6201', title: 'Ontwikkelen, produceren en uitgeven van software', main: true }]
};

let lines: string[] = [];
beforeEach(() => {
	lines = [];
	configureEvents({ write: (_level, line) => lines.push(line) });
});
afterEach(resetEvents);

const pdfFile = (bytes: Uint8Array, name = 'client.pdf') =>
	new File([bytes.slice()], name, { type: 'application/pdf' });

const open = async (file: File | null, authed = true, headers: Record<string, string> = {}) => {
	const body = new FormData();
	if (file) body.set('file', file);
	try {
		return await (actions.open as unknown as (e: unknown) => Promise<unknown>)({
			locals: { authed },
			request: new Request('http://x.test/financials/client?/open', { method: 'POST', body, headers }),
			url: new URL('http://x.test/financials/client?/open')
		});
	} catch (e) {
		return e;
	}
};

const locationOf = (result: unknown): URL => {
	const location = (result as { location?: string }).location ?? '';
	return new URL(location, 'http://x.test');
};

describe('Open', () => {
	it('starts a new client from a plain extract, with the suggested industry', async () => {
		const result = await open(pdfFile(await textPdf(EXTRACT_LINES)));
		expect(result).toMatchObject({ status: 303 });
		const url = locationOf(result);
		expect(url.pathname).toBe('/financials/client');
		expect(url.searchParams.get('from')).toBe('kvk');
		expect(url.searchParams.get('opened')).toBe('new');
		expect(url.searchParams.get('region')).toBe('europe');
		expect(parseValuationNav(url.searchParams).case).toEqual(extract);
	});

	it('reopens a saved client with its own settings', async () => {
		const nav = { ...parseValuationNav(new URLSearchParams()), case: extract, peers: ['MSFT', 'SAP'] };
		const saved = await writeClientPdf(
			await textPdf(EXTRACT_LINES),
			serializeClientFile(nav, 'industries') ?? '',
			new Date()
		);
		if (!saved.ok) throw new Error('save failed');
		const url = locationOf(await open(pdfFile(saved.bytes)));
		expect(url.searchParams.get('from')).toBe('industries');
		expect(url.searchParams.get('opened')).toBe('saved');
		expect(url.searchParams.getAll('peer')).toEqual(['MSFT', 'SAP']);
	});

	it('opens a hand-built signed extract, and reopens a client saved into it without its signature field', async () => {
		const signed = await signedPdf(EXTRACT_LINES);
		expect(await signatureFieldCount(signed)).toBe(1);
		const opened = locationOf(await open(pdfFile(signed)));
		expect(opened.searchParams.get('opened')).toBe('new');
		expect(parseValuationNav(opened.searchParams).case).toEqual(extract);

		const nav = { ...parseValuationNav(new URLSearchParams()), case: extract, peers: ['ASML'] };
		const saved = await writeClientPdf(signed, serializeClientFile(nav, 'kvk') ?? '', new Date());
		if (!saved.ok) throw new Error('save failed');
		expect(await signatureFieldCount(saved.bytes)).toBe(0);
		const reopened = locationOf(await open(pdfFile(saved.bytes)));
		expect(reopened.searchParams.get('opened')).toBe('saved');
		expect(reopened.searchParams.getAll('peer')).toEqual(['ASML']);
	});

	it('offers to start fresh when the saved data cannot be read', async () => {
		const saved = await writeClientPdf(await textPdf(EXTRACT_LINES), 'not json', new Date());
		if (!saved.ok) throw new Error('save failed');
		const result = await open(pdfFile(saved.bytes));
		expect(result).toMatchObject({
			status: 400,
			data: { message: "This file's valuation data can't be read." }
		});
		const fresh = (result as { data: { freshHref: string } }).data.freshHref;
		expect(new URL(fresh, 'http://x.test').searchParams.get('from')).toBe('kvk');
		expect(new URL(fresh, 'http://x.test').searchParams.get('opened')).toBe('new');
	});

	it('refuses a saved client whose KvK number is not the one in its extract', async () => {
		const nav = { ...parseValuationNav(new URLSearchParams()), case: extract };
		const other = await textPdf(EXTRACT_LINES.map((line) => line.replace('12345678', '87654321')));
		const saved = await writeClientPdf(other, serializeClientFile(nav, 'kvk') ?? '', new Date());
		if (!saved.ok) throw new Error('save failed');
		expect(await open(pdfFile(saved.bytes))).toMatchObject({
			status: 400,
			data: { message: "This file's saved client does not match its KvK extract." }
		});
	});

	it('refuses without login, without a file, and a file that is not a PDF', async () => {
		expect(await open(pdfFile(await textPdf(EXTRACT_LINES)), false)).toMatchObject({ status: 401 });
		expect(await open(null)).toMatchObject({ status: 400 });
		expect(await open(new File(['hello'], 'a.txt'))).toMatchObject({ status: 400 });
	});

	it('refuses an oversized request before reading the form', async () => {
		const result = await open(pdfFile(await textPdf(['x'])), true, {
			'content-length': String(MAX_KVK_BYTES + 128 * 1024)
		});
		expect(result).toMatchObject({ status: 413 });
	});

	it('logs only whether the file held saved data', async () => {
		await open(pdfFile(await textPdf(EXTRACT_LINES), 'Voorbeeld B.V. (valuation).pdf'));
		const logged = lines.join('\n');
		expect(logged).toContain('"client_opened"');
		expect(logged).toContain('"saved":false');
		for (const secret of ['Voorbeeld', '12345678', '6201', 'valuation).pdf']) expect(logged).not.toContain(secret);
	});
});

describe('load', () => {
	const run = async (query: string, authed = true) => {
		const headers: Record<string, string> = {};
		const result = await (load as unknown as (e: unknown) => Promise<Record<string, unknown>>)({
			locals: { authed, interactive: authed, denied: false },
			url: new URL(`http://x.test/financials/client?${query}`),
			setHeaders: (h: Record<string, string>) => Object.assign(headers, h),
			cookies: { set: vi.fn() }
		});
		return { result, headers };
	};

	it('is never cached', async () => {
		expect((await run('')).headers['cache-control']).toBe('private, no-store');
	});

	it('reads the client and how its industry was chosen from the address', async () => {
		const href = (await open(pdfFile(await textPdf(EXTRACT_LINES)))) as { location: string };
		const { result } = await run(href.location.split('?')[1] ?? '');
		expect(result).toMatchObject({ authed: true, from: 'kvk', nav: { case: extract } });
		expect(result.caseView).not.toBeNull();
	});

	const INDUSTRY = 'Software (System & Application)';
	const query = `industry=${encodeURIComponent(INDUSTRY)}&from=industries`;

	it('keeps the industry and says it was checked', async () => {
		const { result } = await run(query);
		expect(result).toMatchObject({ savedIndustry: INDUSTRY, industryCheck: 'ok', nav: { industry: INDUSTRY } });
	});

	it('keeps an industry the list no longer has, and says so', async () => {
		vi.mocked(getIndustries).mockResolvedValueOnce(['Retail (General)']);
		const { result } = await run(query);
		expect(result).toMatchObject({ savedIndustry: INDUSTRY, industryCheck: 'gone', nav: { industry: null } });
	});

	it('keeps the industry when the list could not be loaded', async () => {
		vi.mocked(getIndustries).mockRejectedValueOnce(new Error('upstream'));
		const { result } = await run(query);
		expect(result).toMatchObject({ savedIndustry: INDUSTRY, industryCheck: 'unchecked' });
	});

	it('has no industry to check when the address names none', async () => {
		expect((await run('from=kvk')).result).toMatchObject({ savedIndustry: null, industryCheck: 'ok' });
	});

	it('gives nothing of the client to someone without access', async () => {
		const { result } = await run('from=kvk', false);
		expect(result).toMatchObject({ authed: false, caseView: null });
	});
});

describe('Save', () => {
	type Renderer = (component: unknown, options: { props: unknown }) => { body: string };

	it('draws its controls disabled until the page has hydrated', async () => {
		const href = (await open(pdfFile(await textPdf(EXTRACT_LINES)))) as { location: string };
		at.url = new URL(href.location, 'http://x.test');
		const data = await (load as unknown as (e: unknown) => Promise<Record<string, unknown>>)({
			locals: { authed: true, interactive: true, denied: false },
			url: at.url,
			setHeaders: vi.fn(),
			cookies: { set: vi.fn() }
		});
		const props = { data: { ...data, interactive: true, admin: false, mayUseClient: true }, form: null, params: {} };
		// a server render is what the browser shows before hydration: onMount has not run
		const body = (render as unknown as Renderer)(Page, { props }).body;
		const save = /<form class="upload[^"]*" aria-label="Save client">([^]*?)<\/form>/.exec(body)?.[1] ?? '';
		expect(save).toMatch(/<input id="save-file"[^>]* disabled=""/);
		expect(save).toMatch(/<button type="submit" disabled=""[^>]*>Save client<\/button>/);
	});

	it('loads pdf-lib only when it is clicked: nothing but a dynamic import reaches the PDF writer', () => {
		const root = join(import.meta.dirname, '..', '..', '..');
		const files = (readdirSync(join(root, 'lib'), { recursive: true, encoding: 'utf8' }) as string[])
			.map((file) => join(root, 'lib', file))
			.concat(
				(readdirSync(join(root, 'routes'), { recursive: true, encoding: 'utf8' }) as string[]).map((file) =>
					join(root, 'routes', file)
				)
			)
			.filter((file) => /\.(ts|svelte)$/.test(file) && !/\.test\.ts$|[\\/]testing[\\/]/.test(file));
		const name = (file: string) => relative(root, file).replace(/\\/g, '/');
		const importing = (pattern: RegExp) => files.filter((file) => pattern.test(readFileSync(file, 'utf8'))).map(name);
		expect(importing(/from 'pdf-lib'/)).toEqual(['lib/client/pdf-write.ts']);
		// a type-only import is erased from the build, so it loads nothing
		expect(importing(/^\s*import (?!type )[^;]*from '[^']*pdf-write'/m)).toEqual([]);
		expect(importing(/import\('#lib\/client\/pdf-write'\)/)).toEqual(['routes/financials/client/+page.svelte']);
	});
});
