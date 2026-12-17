// The parts of the site shell around every page: the footer, the Content-Security-Policy in vite.config.ts, app.html
// and the analytics start-up in the root layout. The config files are read as data; the footer is rendered.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render } from 'svelte/server';
import { describe, expect, it, vi } from 'vitest';

const at = vi.hoisted(() => ({ url: new URL('http://x.test/') }));
vi.mock('$app/state', () => ({
	page: {
		get url() {
			return at.url;
		}
	}
}));

import SiteFooter from '#lib/components/SiteFooter.svelte';
import { withoutComments } from '#lib/testing/rendered';

const ROOT = join(import.meta.dirname, '..', '..');
const read = (path: string): string => readFileSync(join(ROOT, path), 'utf8');

type Renderer = (component: unknown, options: { props: unknown }) => { body: string };
const footer = (path: string): string => {
	at.url = new URL(path, 'http://x.test');
	return withoutComments((render as unknown as Renderer)(SiteFooter, { props: {} }).body);
};

describe('the footer', () => {
	it('links the four data sources, About and GitHub, and says it is not investment advice', () => {
		const out = footer('/');
		expect([...out.matchAll(/<a href="([^"]+)" rel="noreferrer"/g)].map((m) => m[1])).toEqual([
			'https://pages.stern.nyu.edu/~adamodar/',
			'https://data.worldbank.org/indicator/NY.GDP.MKTP.CD',
			'https://site.financialmodelingprep.com/',
			'https://finance.yahoo.com/',
			'https://github.com/jan-ru/my-svelte-app'
		]);
		expect(out).toMatch(/<a href="\/about"[^>]*>About<\/a>/);
		expect(out).toContain('For information only, not investment advice.');
	});

	it('adds the Yahoo notice on /financials only', () => {
		expect(footer('/financials')).toContain('Yahoo Finance data is unofficial and may be delayed.');
		expect(footer('/')).not.toContain('Yahoo Finance data is unofficial');
		expect(footer('/financials/valuation')).not.toContain('Yahoo Finance data is unofficial');
	});
});

describe('the Content-Security-Policy', () => {
	it('is in hash mode with the directives the spec lists, and nothing loaded from outside the site', () => {
		const config = read('vite.config.ts');
		expect(config).toMatch(/csp: \{\s*mode: 'hash',/);
		const block = /directives: \{([^}]*)\}/.exec(config)?.[1] ?? '';
		const directives = Object.fromEntries(
			[...block.matchAll(/'([a-z-]+)': \[([^\]]*)\]/g)].map((m) => [
				m[1],
				[...(m[2] ?? '').matchAll(/'([^']+)'/g)].map((v) => v[1])
			])
		);
		expect(directives).toEqual({
			'default-src': ['self'],
			'script-src': ['self'],
			'style-src': ['self', 'unsafe-inline'],
			'img-src': ['self', 'data:'],
			'connect-src': ['self'],
			'object-src': ['none'],
			'base-uri': ['self'],
			'form-action': ['self'],
			'frame-ancestors': ['none']
		});
	});
});

describe('app.html', () => {
	it('sets the language, the favicon, the viewport and preloading on hover', () => {
		const html = read('src/app.html');
		expect(html).toContain('<html lang="en">');
		expect(html).toContain('<link rel="icon" href="%sveltekit.assets%/favicon.png" />');
		expect(html).toContain('<meta name="viewport" content="width=device-width" />');
		expect(html).toContain('<body data-sveltekit-preload-data="hover">');
		expect(html).toContain('<div style="display: contents;">%sveltekit.body%</div>');
	});
});

describe('the analytics start-up', () => {
	it('starts Analytics and Speed Insights in onMount through the generic entry points, and reports route changes', () => {
		const layout = read('src/routes/+layout.svelte');
		expect(layout).toContain("import { inject, pageview } from '@vercel/analytics';");
		expect(layout).toContain("import { injectSpeedInsights } from '@vercel/speed-insights';");
		expect(layout).not.toMatch(/@vercel\/(analytics|speed-insights)\/sveltekit/);
		const mount = /onMount\(\(\) => \{([^]*?)\n\t\}\);/.exec(layout)?.[1] ?? '';
		expect(mount).toMatch(/inject\(\{[^}]*disableAutoTrack: true[^}]*\}, config\);/);
		expect(mount).toContain('injectSpeedInsights(');
		const navigate = /afterNavigate\(\(\) => \{([^]*?)\n\t\}\);/.exec(layout)?.[1] ?? '';
		expect(navigate).toContain('pageview({ route, path: page.url.pathname });');
		expect(navigate).toContain('speedInsights?.setRoute(route);');
	});
});
