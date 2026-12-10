import { describe, expect, it, vi } from 'vitest';
import { PAGE_SIZE, PREVIEW_ROWS } from '#lib/companies';
import { render } from 'svelte/server';
import { load } from './+page.server';
import Page from './+page.svelte';
import { withoutComments } from '#lib/testing/rendered';

type Data = {
	result: { rows: unknown[]; total: number; page: number; pages: number };
	filters: Record<string, string>;
	preview: boolean;
};
const run = async (query: string, interactive: boolean) =>
	(await load({
		url: new URL(`http://x.test/companies${query}`),
		locals: { authed: interactive, interactive },
		setHeaders: vi.fn()
	} as unknown as Parameters<typeof load>[0])) as unknown as Data;

describe('companies loader', () => {
	it('gives anonymous visitors the first 20 unfiltered rows, whatever the query says', async () => {
		const plain = await run('', false);
		const asked = await run('?country=Japan&industry=Steel&q=zzz&page=7&sic=1234', false);
		expect(asked).toEqual(plain);
		expect(plain.preview).toBe(true);
		expect(plain.result.rows).toHaveLength(PREVIEW_ROWS);
		expect(plain.result.total).toBeGreaterThan(40_000);
		expect([plain.result.page, plain.result.pages]).toEqual([1, 1]);
		expect(Object.values(plain.filters).every((v) => v === '')).toBe(true);
	});
	it('keeps the full interactive behaviour for logged-in requests', async () => {
		const japan = await run('?country=Japan', true);
		expect(japan.preview).toBe(false);
		expect(japan.filters.country).toBe('Japan');
		expect(japan.result.rows).toHaveLength(PAGE_SIZE);
		expect(japan.result.pages).toBeGreaterThan(1);
	});
});

describe('companies page', () => {
	type Renderer = (component: unknown, options: { props: unknown }) => { body: string };
	/** The page as the loader's data renders it, without Svelte's comment markers. */
	const show = async (query: string, interactive: boolean): Promise<string> => {
		const data = { ...(await run(query, interactive)), interactive, admin: false, mayUseClient: false };
		return withoutComments((render as unknown as Renderer)(Page, { props: { data, params: {} } }).body);
	};

	it('shows anonymous visitors the login prompt instead of the form, with plain cells and no multiples links', async () => {
		const body = await show('', false);
		expect(body).toMatch(/class="login-prompt[^"]*" role="note"><a href="\/login\?from=%2Fcompanies"/);
		expect(body).not.toContain('<form');
		expect(body).not.toContain('>multiples</a>');
		expect(body).toContain('Showing the first 20 companies.');
	});

	it('gives the form, and Reset filters only once a filter is set', async () => {
		const plain = await show('', true);
		expect(plain).toMatch(/<form method="get"[^>]*><label for="industry">/);
		expect(plain).not.toContain('login-prompt');
		expect(plain).not.toContain('Reset filters');
		expect(await show('?country=Japan', true)).toMatch(/<a class="button" href="\/companies">Reset filters<\/a>/);
	});

	it('names an active SIC code with its title, keeps it in the form and links to the list without it', async () => {
		const body = await show('?sic=7372&country=Japan', true);
		expect(body).toMatch(/Only companies with SIC code <code>7372<\/code> \(Prepackaged Software [^<]*\)\./);
		expect(body).toContain('<input type="hidden" name="sic" value="7372"/>');
		expect(body).toContain('<a href="/companies?country=Japan">Remove this filter</a>');
		expect(await show('?country=Japan', true)).not.toContain('Only companies with SIC code');
	});

	it('writes the status line with the counts and the page, or says the industry is unknown', async () => {
		const japan = await show('?country=Japan', true);
		expect(japan).toMatch(
			/<p role="status" class="note[^"]*">[\d,]+\s+companies\s*in [\d,]+ industries,\s+[\d,]+ sectors?,\s+1 region,\s+1 sub group and\s+[\d,]+ exchanges?\.\s+Page 1 of \d+\.<\/p>/
		);
		expect(await show('?industry=Nothing%20Like%20It', true)).toContain(
			'<p role="status">Unknown industry “Nothing Like It”.</p>'
		);
	});

	it('links each industry to its multiples, and pages with Next and Previous that keep the filters', async () => {
		const first = await show('?country=Japan', true);
		expect(first).toMatch(
			/<a class="src[^"]*" href="\/\?i=[^"]+" aria-label="Multiples for [^"]+"[^>]*>multiples<\/a>/
		);
		expect(first).toMatch(/<a href="\/companies\?country=Japan&amp;page=2" rel="next"[^>]*>Next<\/a>/);
		expect(first).not.toContain('rel="prev"');
		const second = await show('?country=Japan&page=2', true);
		expect(second).toMatch(/<a href="\/companies\?country=Japan" rel="prev"[^>]*>Previous<\/a>/);
		expect(second).toMatch(/<nav class="pager[^"]*" aria-label="Pages">/);
	});
});
