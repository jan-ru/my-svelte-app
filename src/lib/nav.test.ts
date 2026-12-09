import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { ABOUT_SECTIONS, CLIENT_HOME, EXPLORE_HOME, EXPLORE_LINKS, aboutLink, inExplore, mainLinks } from './nav';
import { CLIENT_PATH } from './client/view';

describe('explore navigation', () => {
	it('recognises exactly the explore pages', () => {
		for (const l of EXPLORE_LINKS) expect(inExplore(l.href)).toBe(true);
		for (const p of ['/', '/financials', '/about', '/countriesx', '/countries/x']) expect(inExplore(p)).toBe(false);
	});
	it('opens on the first page', () => {
		expect(EXPLORE_HOME).toBe('/countries');
	});
});

describe('about sections', () => {
	const page = readFileSync(new URL('../routes/about/+page.svelte', import.meta.url), 'utf8');
	it('each menu entry points at a heading with that id', () => {
		for (const s of ABOUT_SECTIONS) expect(page).toContain(`<h2 id="${s.id}">`);
	});
	it('has unique ids', () => {
		expect(new Set(ABOUT_SECTIONS.map((s) => s.id)).size).toBe(ABOUT_SECTIONS.length);
	});
});

describe('mainLinks', () => {
	const current = (pathname: string) =>
		mainLinks(pathname)
			.filter((l) => l.current)
			.map((l) => l.label);
	it('lists the four work pages from broad to narrow', () => {
		expect(mainLinks('/').map((l) => l.label)).toEqual(['Explore', 'Multiples', 'Financials', 'Valuation']);
	});
	it('marks exactly the page you are on', () => {
		expect(current('/')).toEqual(['Multiples']);
		expect(current('/companies')).toEqual(['Explore']);
		expect(current('/financials')).toEqual(['Financials']);
		expect(current('/financials/valuation')).toEqual(['Valuation']);
	});
	it('marks nothing on a page outside the menu', () => {
		expect(current('/login')).toEqual([]);
		expect(current('/about')).toEqual([]);
	});
	it('adds Client after Valuation only when asked', () => {
		expect(mainLinks('/', { client: true }).map((l) => l.label)).toEqual([
			'Explore',
			'Multiples',
			'Financials',
			'Valuation',
			'Client'
		]);
		expect(mainLinks('/', { client: false }).map((l) => l.label)).not.toContain('Client');
	});
	it('links Client to the bare Client page and marks it there', () => {
		const client = mainLinks('/financials/client', { client: true }).find((l) => l.label === 'Client');
		expect(client).toEqual({ href: '/financials/client', label: 'Client', current: true });
		expect(
			mainLinks('/financials/client', { client: true })
				.filter((l) => l.current)
				.map((l) => l.label)
		).toEqual(['Client']);
	});
	it('keeps its own copy of the Client address equal to the client module', () => {
		expect(CLIENT_HOME).toBe(CLIENT_PATH);
	});
});

describe('aboutLink', () => {
	it('is marked only on the About page', () => {
		expect(aboutLink('/about')).toEqual({ href: '/about', label: 'About', current: true });
		expect(aboutLink('/').current).toBe(false);
	});
});
