import { describe, expect, it } from 'vitest';
import type { PageResult } from './check.ts';
import { probeResult } from './result.ts';
import { fromExtra, percentile, probeText, summarize, toExtra, type ProbeSummary } from './summary.ts';

const page = (path: string, outcome: PageResult['outcome'], status: PageResult['status'], ms: number): PageResult => ({
	path,
	outcome,
	status,
	ms,
	checks: outcome === 'up' ? 1 : 3
});
const run = (time: string, pages: readonly PageResult[]) => probeResult(new Date(time), pages);
const WINDOW = { since: new Date('2026-12-01T00:00:00Z'), until: new Date('2026-12-08T00:00:00Z') };

describe('percentile', () => {
	it('is the nearest rank', () => {
		expect(percentile([], 50)).toBeUndefined();
		expect(percentile([7], 95)).toBe(7);
		expect(percentile([4, 1, 3, 2], 50)).toBe(2);
		expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20], 95)).toBe(19);
	});
});

describe('summarize', () => {
	it('measures nothing without runs in the window', () => {
		expect(summarize([], WINDOW)).toEqual({ summary: undefined, unreadable: 0 });
		const outside = [
			run('2026-11-30T23:59:59Z', [page('/', 'up', 200, 100)]),
			run('2026-12-08T00:00:00Z', [page('/', 'up', 200, 100)])
		];
		expect(summarize(outside, WINDOW).summary).toBeUndefined();
	});

	it('sums runs that were all up', () => {
		const runs = [
			run('2026-12-01T00:00:00Z', [page('/', 'up', 200, 100), page('/financials', 'up', 200, 300)]),
			run('2026-12-02T00:00:00Z', [page('/', 'up', 200, 200), page('/financials', 'up', 200, 400)])
		];
		expect(summarize(runs, WINDOW)).toEqual({
			summary: { runs: 2, uptimePct: 100, p50Ms: 200, p95Ms: 400, incidents: 0 },
			unreadable: 0
		});
	});

	it('counts slow as up and down as not, and an incident per run', () => {
		const runs = [
			run('2026-12-03T00:00:00Z', [page('/', 'up', 200, 100), page('/financials', 'slow', 200, 5000)]),
			run('2026-12-04T00:00:00Z', [page('/', 'down', 'timeout', 10000), page('/financials', 'up', 200, 300)]),
			run('2026-12-05T00:00:00Z', [page('/', 'up', 200, 150), page('/financials', 'up', 200, 250)])
		];
		expect(summarize(runs, WINDOW).summary).toEqual({
			runs: 3,
			uptimePct: 83.3,
			p50Ms: 250,
			p95Ms: 5000,
			incidents: 2
		});
	});

	it('leaves the response times out when no page answered 200', () => {
		const runs = [run('2026-12-03T00:00:00Z', [page('/', 'down', 500, 40)])];
		expect(summarize(runs, WINDOW).summary).toEqual({ runs: 1, uptimePct: 0, incidents: 1 });
	});

	it('skips and counts what it cannot read', () => {
		const runs = [run('2026-12-03T00:00:00Z', [page('/', 'up', 200, 100)]), { schema: 9 }, 'garbage', undefined];
		expect(summarize(runs, WINDOW)).toEqual({
			summary: { runs: 1, uptimePct: 100, p50Ms: 100, p95Ms: 100, incidents: 0 },
			unreadable: 3
		});
	});
});

const FULL: ProbeSummary = { runs: 336, uptimePct: 99.8, p50Ms: 190, p95Ms: 640, incidents: 1 };

describe('toExtra and fromExtra', () => {
	it('names the metrics.json extra fields', () => {
		expect(toExtra(FULL)).toEqual({
			production_probe_runs: 336,
			production_uptime_pct: 99.8,
			production_response_p50_ms: 190,
			production_response_p95_ms: 640,
			production_incidents: 1
		});
		expect(toExtra({ runs: 1, uptimePct: 0, incidents: 1 })).toEqual({
			production_probe_runs: 1,
			production_uptime_pct: 0,
			production_incidents: 1
		});
	});

	it('reads back what toExtra wrote, and nothing else', () => {
		expect(fromExtra(toExtra(FULL))).toEqual(FULL);
		expect(fromExtra(toExtra({ runs: 1, uptimePct: 0, incidents: 1 }))).toEqual({
			runs: 1,
			uptimePct: 0,
			incidents: 1
		});
		expect(fromExtra(undefined)).toBeUndefined();
		expect(fromExtra({})).toBeUndefined();
		expect(fromExtra({ ...toExtra(FULL), production_probe_runs: 'many' })).toBeUndefined();
		expect(fromExtra({ ...toExtra(FULL), production_uptime_pct: 101 })).toBeUndefined();
	});
});

describe('probeText', () => {
	it('is one line for the quality page', () => {
		expect(probeText(FULL)).toBe('99.8% up over 336 runs, median 190 ms, p95 640 ms, 1 incident');
		expect(probeText({ runs: 1, uptimePct: 0, incidents: 2 })).toBe('0.0% up over 1 run, 2 incidents');
	});
});
