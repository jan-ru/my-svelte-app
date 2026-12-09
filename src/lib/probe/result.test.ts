import { describe, expect, it } from 'vitest';
import type { PageResult } from './check.ts';
import { parseProbeResult, probeResult, resultMarkdown } from './result.ts';

const UP: PageResult = { path: '/', outcome: 'up', status: 200, ms: 182, checks: 1 };
const SLOW: PageResult = { path: '/financials', outcome: 'slow', status: 200, ms: 4120, checks: 3 };
const STARTED = new Date('2026-12-09T10:00:00.000Z');

describe('probeResult', () => {
	it('records the run and its outcome', () => {
		expect(probeResult(STARTED, [UP, SLOW])).toEqual({
			schema: 1,
			started_at: '2026-12-09T10:00:00.000Z',
			outcome: 'incident',
			pages: [UP, SLOW]
		});
		expect(probeResult(STARTED, [UP]).outcome).toBe('ok');
	});
});

describe('parseProbeResult', () => {
	it('reads back what probeResult wrote, through JSON', () => {
		const result = probeResult(STARTED, [UP, SLOW, { ...UP, path: '/industries', outcome: 'down', status: 'timeout' }]);
		expect(parseProbeResult(JSON.parse(JSON.stringify(result)) as unknown)).toEqual(result);
	});

	const valid = probeResult(STARTED, [UP]);
	it.each([
		['not an object', 'x'],
		['another schema', { ...valid, schema: 2 }],
		['a bad time', { ...valid, started_at: 'yesterday' }],
		['a bad outcome', { ...valid, outcome: 'fine' }],
		['no pages', { ...valid, pages: [] }],
		['a page without a path', { ...valid, pages: [{ ...UP, path: 3 }] }],
		['a bad page outcome', { ...valid, pages: [{ ...UP, outcome: 'meh' }] }],
		['a bad status', { ...valid, pages: [{ ...UP, status: 'lost' }] }],
		['a status out of range', { ...valid, pages: [{ ...UP, status: 99 }] }],
		['a negative time', { ...valid, pages: [{ ...UP, ms: -1 }] }],
		['zero checks', { ...valid, pages: [{ ...UP, checks: 0 }] }]
	])('refuses %s', (_name, value) => {
		expect(parseProbeResult(value)).toBeUndefined();
	});
});

describe('resultMarkdown', () => {
	it('is a heading line and a table of the pages', () => {
		expect(resultMarkdown(probeResult(STARTED, [UP, SLOW]))).toBe(
			[
				'Probe at 2026-12-09T10:00:00.000Z: incident',
				'',
				'| Page | Outcome | Status | ms | Checks |',
				'|---|---|---|---|---|',
				'| `/` | up | 200 | 182 | 1 |',
				'| `/financials` | slow | 200 | 4120 | 3 |',
				''
			].join('\n')
		);
	});
});
