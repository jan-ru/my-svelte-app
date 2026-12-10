import { describe, expect, it } from 'vitest';
import { at } from '../at.ts';
import { classify, probePage, runOutcome, type Check, type PageResult } from './check.ts';

const RETRY = { slow_ms: 3000, attempts: 3, retry_delay_s: 60 };

/** A fetcher that answers the given checks in turn (the last one again once they run out), and what it was asked. */
function fakeFetch(checks: readonly Check[]) {
	const paths: string[] = [];
	const fetchPage = (path: string): Promise<Check> => {
		paths.push(path);
		return Promise.resolve(at(checks, Math.min(paths.length, checks.length) - 1));
	};
	return { paths, fetchPage };
}

function fakeWait() {
	const waits: number[] = [];
	const wait = (ms: number): Promise<void> => {
		waits.push(ms);
		return Promise.resolve();
	};
	return { waits, wait };
}

describe('classify', () => {
	it('is down on a timeout, a network failure or any status but 200, slow over slow_ms, and up otherwise', () => {
		const down: readonly Check[] = [
			{ status: 'timeout', ms: 10000 },
			{ status: 'network', ms: 5 },
			{ status: 301, ms: 10 },
			{ status: 303, ms: 10 },
			{ status: 304, ms: 10 },
			{ status: 404, ms: 10 },
			{ status: 500, ms: 10 }
		];
		expect(down.map((check) => classify(check, 3000))).toEqual(down.map(() => 'down'));
		expect(classify({ status: 200, ms: 3001 }, 3000)).toBe('slow');
		expect(classify({ status: 200, ms: 3000 }, 3000)).toBe('up');
		expect(classify({ status: 200, ms: 10 }, 3000)).toBe('up');
	});
	it.each([
		[{ status: 200, ms: 3000 }, 'up'],
		[{ status: 200, ms: 3001 }, 'slow'],
		[{ status: 200, ms: 10 }, 'up'],
		[{ status: 304, ms: 10 }, 'down'],
		[{ status: 303, ms: 10 }, 'down'],
		[{ status: 500, ms: 10 }, 'down'],
		[{ status: 'timeout', ms: 10000 }, 'down'],
		[{ status: 'network', ms: 5 }, 'down']
	] as const)('%o is %s', (check, expected) => {
		expect(classify(check, 3000)).toBe(expected);
	});
});

describe('probePage', () => {
	it('checks a page once when it is up', async () => {
		const f = fakeFetch([{ status: 200, ms: 120 }]);
		const w = fakeWait();
		expect(await probePage('/', RETRY, f.fetchPage, w.wait)).toEqual({
			path: '/',
			outcome: 'up',
			status: 200,
			ms: 120,
			checks: 1
		});
		expect(f.paths).toEqual(['/']);
		expect(w.waits).toEqual([]);
	});

	it('stops retrying once the page is back', async () => {
		const f = fakeFetch([
			{ status: 500, ms: 80 },
			{ status: 200, ms: 150 }
		]);
		const w = fakeWait();
		expect(await probePage('/industries', RETRY, f.fetchPage, w.wait)).toEqual({
			path: '/industries',
			outcome: 'up',
			status: 200,
			ms: 150,
			checks: 2
		});
		expect(w.waits).toEqual([60000]);
	});

	it('ends down after every attempt failed, with the last check', async () => {
		const f = fakeFetch([
			{ status: 'network', ms: 3 },
			{ status: 502, ms: 40 },
			{ status: 'timeout', ms: 10000 }
		]);
		const w = fakeWait();
		expect(await probePage('/financials', RETRY, f.fetchPage, w.wait)).toEqual({
			path: '/financials',
			outcome: 'down',
			status: 'timeout',
			ms: 10000,
			checks: 3
		});
		expect(f.paths).toHaveLength(3);
		expect(w.waits).toEqual([60000, 60000]);
	});

	it('ends slow when the page stays slow', async () => {
		const f = fakeFetch([{ status: 200, ms: 5000 }]);
		const w = fakeWait();
		const result = await probePage('/', RETRY, f.fetchPage, w.wait);
		expect(result).toMatchObject({ outcome: 'slow', checks: 3 });
	});

	it('checks once with attempts 1', async () => {
		const f = fakeFetch([{ status: 500, ms: 10 }]);
		const w = fakeWait();
		const result = await probePage('/', { ...RETRY, attempts: 1 }, f.fetchPage, w.wait);
		expect(result).toMatchObject({ outcome: 'down', checks: 1 });
		expect(w.waits).toEqual([]);
	});
});

describe('runOutcome', () => {
	const page = (outcome: PageResult['outcome']): PageResult => ({ path: '/', outcome, status: 200, ms: 1, checks: 1 });
	it('is ok when every page ended up', () => {
		expect(runOutcome([page('up'), page('up')])).toBe('ok');
	});
	it('is an incident when a page ended slow or down', () => {
		expect(runOutcome([page('up'), page('slow')])).toBe('incident');
		expect(runOutcome([page('down')])).toBe('incident');
	});
});
