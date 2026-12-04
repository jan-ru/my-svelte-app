import { describe, expect, it } from 'vitest';
import {
	cellText,
	compareLighthouse,
	comparisonMarkdown,
	isLighthouseReport,
	pagesFromResults,
	type PageScores
} from './lighthouse.ts';
import { lighthouseTable } from './overview/pages.ts';

/** A Lighthouse result as `lhci collect` writes it, reduced to what is read. */
const lhr = (path: string, scores: Readonly<Record<string, number | null>>) => ({
	requestedUrl: `http://localhost:4173${path}`,
	categories: Object.fromEntries(Object.entries(scores).map(([key, score]) => [key, { score }]))
});

const full = { performance: 0.9, accessibility: 1, 'best-practices': 0.96, seo: 1 };

describe('pagesFromResults', () => {
	it('gives every page its scores, sorted by path, with best-practices renamed as in metrics.json', () => {
		const pages = pagesFromResults([lhr('/countries', full), lhr('/', { ...full, performance: 0.75 })]);
		expect(pages).toEqual([
			{ path: '/', performance: 0.75, accessibility: 1, best_practices: 0.96, seo: 1 },
			{ path: '/countries', performance: 0.9, accessibility: 1, best_practices: 0.96, seo: 1 }
		]);
	});
	it('leaves out a category Lighthouse could not score, a page with no scores and anything not a result', () => {
		const pages = pagesFromResults([
			lhr('/about', { ...full, performance: null }),
			lhr('/broken', { performance: null }),
			{ requestedUrl: 'not a url' },
			null
		]);
		expect(pages).toEqual([{ path: '/about', accessibility: 1, best_practices: 0.96, seo: 1 }]);
	});
});

describe('isLighthouseReport', () => {
	const report = {
		version: 1,
		commit: 'abc',
		ref: 'refs/tags/2026.12.05',
		measured_at: '2026-12-05T06:00:00Z',
		pages: [{ path: '/', performance: 0.75, seo: 1 }]
	};
	it('accepts a lighthouse.json', () => {
		expect(isLighthouseReport(report)).toBe(true);
	});
	it('refuses another version, pages that are not a list, or a score outside 0 to 1', () => {
		expect(isLighthouseReport({ ...report, version: 2 })).toBe(false);
		expect(isLighthouseReport({ ...report, pages: {} })).toBe(false);
		expect(isLighthouseReport({ ...report, pages: [{ path: '/', seo: 100 }] })).toBe(false);
		expect(isLighthouseReport({ ...report, pages: [{ seo: 1 }] })).toBe(false);
		expect(isLighthouseReport(null)).toBe(false);
	});
});

const page = (path: string, scores: Omit<PageScores, 'path'>): PageScores => ({ path, ...scores });
const before = [page('/', { performance: 0.85, accessibility: 1, best_practices: 0.96, seo: 1 })];

describe('compareLighthouse', () => {
	it('shows the change in points, and marks a performance drop of 10 points or more', () => {
		const { rows, regressions } = compareLighthouse(
			[page('/', { performance: 0.75, accessibility: 1, best_practices: 0.96, seo: 1 })],
			before
		);
		expect(rows[0]?.cells.performance).toEqual({ points: 75, delta: -10, regressed: true });
		expect(rows[0]?.cells.seo).toEqual({ points: 100, delta: 0, regressed: false });
		expect(regressions).toEqual(['/ Performance: 85 → 75 (−10)']);
	});
	it('does not mark a smaller performance drop, the noise of one run', () => {
		const { regressions } = compareLighthouse([page('/', { ...before[0], performance: 0.79 })], before);
		expect(regressions).toEqual([]);
	});
	it('marks any drop in accessibility, best practices or SEO', () => {
		const { regressions } = compareLighthouse([page('/', { ...before[0], accessibility: 0.98 })], before);
		expect(regressions).toEqual(['/ Accessibility: 100 → 98 (−2)']);
	});
	it('gives a new page, or a run with nothing to compare with, no change and no regression', () => {
		const now = [page('/new', { performance: 0.5 })];
		for (const comparison of [compareLighthouse(now, before), compareLighthouse(now, undefined)]) {
			expect(comparison.rows[0]?.cells.performance).toEqual({ points: 50, delta: undefined, regressed: false });
			expect(comparison.regressions).toEqual([]);
		}
	});
});

describe('cellText', () => {
	it('writes the points and a signed change, or a dash when not scored', () => {
		expect(cellText({ points: 75, delta: -10, regressed: true })).toBe('75 (−10)');
		expect(cellText({ points: 92, delta: 3, regressed: false })).toBe('92 (+3)');
		expect(cellText({ points: 100, delta: 0, regressed: false })).toBe('100');
		expect(cellText({ points: undefined, delta: undefined, regressed: false })).toBe('–');
	});
});

describe('comparisonMarkdown', () => {
	const now = [page('/', { performance: 0.75, accessibility: 1, best_practices: 0.96, seo: 1 })];
	it('is a table with regressions in bold, the release compared with and the list of regressions', () => {
		const text = comparisonMarkdown(compareLighthouse(now, before), '2026.12.05');
		expect(text).toContain('| `/` | **75 (−10)** | 100 | 96 | 100 |');
		expect(text).toContain('Compared with release 2026.12.05.');
		expect(text).toContain('- / Performance: 85 → 75 (−10)');
	});
	it('says when there is nothing to compare with', () => {
		const text = comparisonMarkdown(compareLighthouse(now, undefined), undefined);
		expect(text).toContain('nothing to compare with yet');
		expect(text).toContain('No regressions.');
	});
});

describe('lighthouseTable (the PDF quality page)', () => {
	it('marks a regressed cell and names the release compared with', () => {
		const html = lighthouseTable({
			against: '2026.12.05',
			comparison: compareLighthouse([page('/', { ...before[0], performance: 0.7 })], before)
		});
		expect(html).toContain('<td class="bad">70 (−15)</td>');
		expect(html).toContain('Changes are against 2026.12.05.');
		expect(html).toContain('1 marked.');
	});
	it('says so when no earlier release has scores, and is empty when the tag measured none', () => {
		const html = lighthouseTable({ against: undefined, comparison: compareLighthouse(before, undefined) });
		expect(html).toContain('nothing to compare with yet');
		expect(lighthouseTable(undefined)).toBe('');
	});
});
