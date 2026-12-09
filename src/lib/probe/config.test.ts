import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isPagePath, parseProbeConfig } from './config.ts';

const VALID = {
	enabled: true,
	base_url: 'https://example.vercel.app',
	pages: ['/', '/financials'],
	timeout_ms: 10000,
	slow_ms: 3000,
	attempts: 3,
	retry_delay_s: 60,
	alert: true,
	keep_results: true,
	release_summary: true
};

describe('parseProbeConfig', () => {
	it("accepts the repository's probe.config.json", () => {
		const parsed = parseProbeConfig(JSON.parse(readFileSync('probe.config.json', 'utf8')) as unknown);
		expect(parsed).toMatchObject({ ok: true });
	});

	it('returns valid settings unchanged', () => {
		expect(parseProbeConfig(VALID)).toEqual({ ok: true, config: VALID });
	});

	it.each([
		['not an object', [], 'the settings must be a JSON object'],
		['an unknown key', { ...VALID, extra: 1 }, 'unknown setting extra'],
		['a missing key', { ...VALID, alert: undefined }, 'alert must be true or false'],
		['not a URL', { ...VALID, base_url: 'example' }, 'base_url must be a URL'],
		['http', { ...VALID, base_url: 'http://example.com' }, 'base_url must use https:'],
		[
			'a trailing slash',
			{ ...VALID, base_url: 'https://example.com/' },
			'base_url must have no trailing slash, query or fragment'
		],
		['no pages', { ...VALID, pages: [] }, 'pages must be a non-empty list'],
		[
			'a page with a query',
			{ ...VALID, pages: ['/?a=1'] },
			'page "/?a=1" must be a path starting with / without a query'
		],
		['a boolean as text', { ...VALID, keep_results: 'yes' }, 'keep_results must be true or false'],
		['zero', { ...VALID, timeout_ms: 0 }, 'timeout_ms must be a positive whole number'],
		['a fraction', { ...VALID, attempts: 1.5 }, 'attempts must be a positive whole number'],
		['too many attempts', { ...VALID, attempts: 6 }, 'attempts must be at most 5'],
		['slow at the timeout', { ...VALID, slow_ms: 10000 }, 'slow_ms must be below timeout_ms']
	])('refuses %s', (_name, value, error) => {
		const parsed = parseProbeConfig(value);
		expect(parsed.ok).toBe(false);
		expect(parsed.ok ? [] : parsed.errors).toContain(error);
	});

	it('lists every problem at once', () => {
		const parsed = parseProbeConfig({ ...VALID, alert: 1, attempts: 0 });
		expect(parsed.ok ? [] : parsed.errors).toEqual([
			'alert must be true or false',
			'attempts must be a positive whole number'
		]);
	});
});

describe('isPagePath', () => {
	it.each([
		['/', true],
		['/financials', true],
		['financials', false],
		['//evil.example', false],
		['/a#b', false],
		['/a b', false],
		[3, false]
	])('%s is %s', (value, expected) => {
		expect(isPagePath(value)).toBe(expected);
	});
});
