import { afterEach, describe, expect, it, vi } from 'vitest';
import { cached, createCache } from './cache';
import { configureEvents, resetEvents } from './events';
import { SourceError } from './source-error';

describe('createCache', () => {
	it('reuses a value until it expires', async () => {
		let t = 0;
		const cache = createCache<string>({ ttlMs: 1000, now: () => t });
		const load = vi.fn().mockResolvedValue('a');

		await cache.get('k', load);
		t = 999;
		await cache.get('k', load);
		expect(load).toHaveBeenCalledTimes(1);

		t = 1001;
		await cache.get('k', load);
		expect(load).toHaveBeenCalledTimes(2);
	});

	it('keeps keys separate', async () => {
		const cache = createCache<string>({ ttlMs: 1000 });
		expect(await cache.get('a', async () => 'one')).toBe('one');
		expect(await cache.get('b', async () => 'two')).toBe('two');
	});

	it('shares one load between concurrent callers', async () => {
		const cache = createCache<string>({ ttlMs: 1000 });
		let resolve!: (value: string) => void;
		const load = vi.fn(() => new Promise<string>((r) => (resolve = r)));

		const first = cache.get('k', load);
		const second = cache.get('k', load);
		resolve('x');

		expect(await Promise.all([first, second])).toEqual(['x', 'x']);
		expect(load).toHaveBeenCalledTimes(1);
	});

	it('serves the stale value when a refresh fails', async () => {
		let t = 0;
		const cache = createCache<string>({ ttlMs: 1000, now: () => t });
		await cache.get('k', async () => 'old');

		t = 2000;
		await expect(
			cache.get('k', async () => {
				throw new Error('down');
			})
		).resolves.toBe('old');
	});

	it('backs off for RETRY_MS after a failed refresh', async () => {
		configureEvents({ write: () => {} });
		let t = 0;
		const cache = createCache<string>({ ttlMs: 1000, now: () => t });
		await cache.get('k', async () => 'old');

		t = 2000;
		const failing = vi.fn().mockRejectedValue(new Error('down'));
		await expect(cache.get('k', failing)).resolves.toBe('old');
		expect(failing).toHaveBeenCalledTimes(1);

		t = 2000 + 10 * 60 * 1000 - 1;
		await expect(cache.get('k', failing)).resolves.toBe('old');
		expect(failing).toHaveBeenCalledTimes(1);

		t = 2000 + 10 * 60 * 1000 + 1;
		await expect(cache.get('k', failing)).resolves.toBe('old');
		expect(failing).toHaveBeenCalledTimes(2);
	});

	it('rejects when there is nothing to fall back on, then retries after the failure expires', async () => {
		let t = 0;
		const cache = createCache<string>({ ttlMs: 1000, now: () => t });
		const failing = vi.fn().mockRejectedValue(new Error('down'));
		await expect(cache.get('k', failing)).rejects.toThrow('down');

		// within the failure window the load is not attempted again
		t = 59_999;
		await expect(cache.get('k', failing)).rejects.toThrow('down');
		expect(failing).toHaveBeenCalledTimes(1);

		t = 60_001;
		await expect(cache.get('k', async () => 'ok')).resolves.toBe('ok');
	});
});

describe('createCache size limit', () => {
	const value = (v: string) => async () => v;

	it('drops expired entries first, then the oldest, to stay within maxEntries', async () => {
		let t = 0;
		const cache = createCache<string>({ ttlMs: 1000, now: () => t, maxEntries: 2 });
		await cache.get('a', value('a'));
		t = 600;
		await cache.get('b', value('b'));
		t = 1100; // a has expired, b has not
		await cache.get('c', value('c'));
		const load = vi.fn(value('again'));
		expect(await cache.get('b', load)).toBe('b');
		expect(load).not.toHaveBeenCalled();
		// nothing has expired now, so the oldest (b) makes way for d
		await cache.get('d', value('d'));
		expect(await cache.get('c', load)).toBe('c');
		expect(await cache.get('b', load)).toBe('again');
	});

	it('bounds the remembered failures the same way', async () => {
		const cache = createCache<string>({ ttlMs: 1000, now: () => 0, maxEntries: 1 });
		const failing = async () => {
			throw new Error('down');
		};
		await expect(cache.get('a', failing)).rejects.toThrow('down');
		await expect(cache.get('b', failing)).rejects.toThrow('down');
		// a's failure was dropped to make room, so a loads again instead of rethrowing
		expect(await cache.get('a', value('up'))).toBe('up');
	});
});

describe('cached', () => {
	it('loads once per key and passes every argument through', async () => {
		const load = vi.fn(async (symbol: string, apiKey: string) => `${symbol}:${apiKey}`);
		const get = cached(1000, (symbol: string, _apiKey: string) => symbol, load);
		expect(await get('AAPL', 'K')).toBe('AAPL:K');
		expect(await get('AAPL', 'OTHER')).toBe('AAPL:K');
		expect(await get('MSFT', 'K')).toBe('MSFT:K');
		expect(load).toHaveBeenCalledTimes(2);
	});
	it('keeps a separate cache for each wrapped function', async () => {
		const a = cached(
			1000,
			(key: string) => key,
			async (key: string) => `a:${key}`
		);
		const b = cached(
			1000,
			(key: string) => key,
			async (key: string) => `b:${key}`
		);
		expect(await a('x')).toBe('a:x');
		expect(await b('x')).toBe('b:x');
	});
	it('keeps its entries in the memory of one instance, so a fresh module load fetches again', async () => {
		const load = vi.fn(async (key: string) => key);
		const instance = async () => {
			vi.resetModules();
			const fresh = await import('./cache');
			return fresh.cached(60_000, (key: string) => key, load);
		};
		const first = await instance();
		await first('AAPL');
		await first('AAPL');
		expect(load).toHaveBeenCalledTimes(1);
		const second = await instance();
		await second('AAPL');
		expect(load).toHaveBeenCalledTimes(2);
	});
	it('expires entries by the real clock', async () => {
		vi.useFakeTimers();
		try {
			const load = vi.fn(async () => 'v');
			const get = cached(1000, () => 'k', load);
			await get();
			vi.setSystemTime(Date.now() + 1001);
			await get();
			expect(load).toHaveBeenCalledTimes(2);
		} finally {
			vi.useRealTimers();
		}
	});
});

describe('cache events', () => {
	afterEach(() => {
		resetEvents();
	});
	const capture = () => {
		const records: Record<string, unknown>[] = [];
		configureEvents({ write: (_level, line) => records.push(JSON.parse(line) as Record<string, unknown>) });
		return records;
	};

	it('logs nothing for a cache without a label but a stale copy served', async () => {
		const records = capture();
		let t = 0;
		const cache = createCache<string>({ ttlMs: 1000, now: () => t });
		await cache.get('AAPL', async () => 'old');
		await cache.get('AAPL', async () => 'old');
		expect(records).toEqual([]);
		t = 2000;
		await cache.get('AAPL', () => Promise.reject(new SourceError('limit', 'x')));
		expect(records).toMatchObject([{ level: 'warn', event: 'cache_stale_served', outcome: 'limit' }]);
	});

	it('names a labelled cache in its lookups and its stale copies, never by the key', async () => {
		const records = capture();
		let t = 0;
		const cache = createCache<string>({ ttlMs: 1000, now: () => t, label: { source: 'fmp', operation: 'profile' } });
		let release: (value: string) => void = () => {};
		const first = cache.get('AAPL', () => new Promise((resolve) => (release = resolve)));
		const joined = cache.get('AAPL', async () => 'unused');
		release('old');
		await Promise.all([first, joined]);
		await cache.get('AAPL', async () => 'unused');
		t = 2000;
		await cache.get('AAPL', () => Promise.reject(new Error('https://x.test/?apikey=TOPSECRET')));
		expect(records.map((r) => [r.event, r.result ?? r.outcome])).toEqual([
			['cache_lookup', 'miss'],
			['cache_lookup', 'joined'],
			['cache_lookup', 'hit'],
			['cache_lookup', 'miss'],
			['cache_stale_served', 'error']
		]);
		expect(records.every((r) => r.source === 'fmp' && r.operation === 'profile')).toBe(true);
		expect(JSON.stringify(records)).not.toMatch(/AAPL|TOPSECRET/);
	});

	it('passes a label through cached()', async () => {
		const records = capture();
		const get = cached(
			1000,
			(symbol: string) => symbol,
			async () => 1,
			{ source: 'yahoo', operation: 'news' }
		);
		await get('AAPL');
		expect(records).toMatchObject([{ event: 'cache_lookup', source: 'yahoo', operation: 'news', result: 'miss' }]);
	});
});
