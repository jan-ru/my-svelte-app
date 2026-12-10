// The About page: static text, rendered on the server, and cached like the other public pages.
import { render } from 'svelte/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ISR_EXPIRATION_SECONDS } from '#lib/server/access';
import Page from './+page.svelte';
import { withoutComments } from '#lib/testing/rendered';

type Renderer = (component: unknown, options: { props: unknown }) => { head: string; body: string };
const page = () => {
	const out = (render as unknown as Renderer)(Page, { props: { data: {}, params: {} } });
	return { head: out.head, body: withoutComments(out.body) };
};
const TOKEN = 't'.repeat(40);

afterEach(() => {
	vi.unstubAllEnvs();
	vi.resetModules();
});

describe('about page', () => {
	it('has the three sections its menu links to, under a title with the In development badge', () => {
		const { body } = page();
		expect(body).toMatch(/<h1[^>]*>About<\/h1>\s*<span class=.badge[^>]*>In development<\/span>/);
		expect([...body.matchAll(/<h2 id="([^"]+)"/g)].map((m) => m[1])).toEqual(['pages', 'access', 'sources']);
		expect([...body.matchAll(/<a href="#([^"]+)"/g)].map((m) => m[1])).toEqual(['pages', 'access', 'sources']);
	});

	it('has a card per page in menubar order, marking the pages that need sign-in', () => {
		const { body } = page();
		const cards = [...body.matchAll(/<a class="card[^"]*" href="([^"]+)">((?:(?!<\/a>)[^])*)<\/a>/g)];
		expect(cards.map((m) => m[1])).toEqual([
			'/countries',
			'/industries',
			'/companies',
			'/classification',
			'/',
			'/financials',
			'/financials/valuation'
		]);
		expect(cards.filter((m) => m[2]?.includes('Sign-in required')).map((m) => m[1])).toEqual([
			'/financials',
			'/financials/valuation'
		]);
		expect([...body.matchAll(/<h3(?: class=[^>]*)?>([^<]+)<\/h3>/g)].map((m) => m[1])).toEqual([
			'Explore',
			'Multiples',
			'Financials'
		]);
	});

	it('lists the data sources and says the app only reads them', () => {
		const { body, head } = page();
		const sources = /<ul class=.sources[^>]*>([^]*?)<\/ul>/.exec(body)?.[1] ?? '';
		for (const name of [
			'NYU Stern School of Business (Aswath Damodaran)',
			'CBS, UN Statistics Division and US Census Bureau',
			'World Bank',
			'Financial Modeling Prep',
			'Yahoo Finance',
			'Eulerpool'
		])
			expect(sources).toContain(name);
		expect(body).toMatch(/role="note"[^>]*>\s*The app only reads this data and does not change it\./);
		expect(head).toContain('<title>About – Fetch valuation multiples</title>');
		expect(head).toMatch(/<meta name="description" content="[^"]+"/);
	});

	it('is cached through isrConfig: for a day with a usable token, and not without one', async () => {
		vi.stubEnv('ISR_BYPASS_TOKEN', TOKEN);
		const cached = (await import('./+page.server')).config;
		expect(cached).toMatchObject({ isr: { expiration: ISR_EXPIRATION_SECONDS, bypassToken: TOKEN } });
		vi.resetModules();
		vi.stubEnv('ISR_BYPASS_TOKEN', '');
		expect((await import('./+page.server')).config).toEqual({ isr: false });
	});
});
