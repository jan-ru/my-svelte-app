import { afterEach, describe, expect, it } from 'vitest';
import { configureEvents, resetEvents } from './events';
import { observed, sourceCall } from './source-call';
import { SourceError } from './source-error';

/** The records the sink receives, without the time. */
function capture() {
	const records: Record<string, unknown>[] = [];
	configureEvents({
		write: (_level, line) => {
			const { time: _time, ...record } = JSON.parse(line) as Record<string, unknown>;
			records.push(record);
		}
	});
	return records;
}

afterEach(() => {
	resetEvents();
});

/** A clock that moves 42 ms between its two readings. */
const ticks = () => {
	let t = 1000;
	return () => (t += 42) - 42;
};

describe('observed', () => {
	it('logs an ok call with its duration and passes the value through', async () => {
		const records = capture();
		await expect(observed('fmp', 'profile', async () => 'value', ticks())).resolves.toBe('value');
		expect(records).toEqual([
			{ level: 'info', event: 'source_call', source: 'fmp', operation: 'profile', outcome: 'ok', duration_ms: 42 }
		]);
	});
	it('logs a failure with its kind, at warn, and rethrows it', async () => {
		const records = capture();
		const error = new SourceError('limit', 'x');
		await expect(observed('eulerpool', 'statement', () => Promise.reject(error), ticks())).rejects.toBe(error);
		expect(records).toEqual([
			{
				level: 'warn',
				event: 'source_call',
				source: 'eulerpool',
				operation: 'statement',
				outcome: 'limit',
				duration_ms: 42
			}
		]);
	});
	it('calls anything that is not a SourceError error, and never logs its text', async () => {
		const records = capture();
		await expect(
			observed('yahoo', 'news', () => Promise.reject(new Error('https://x.test/?apikey=TOPSECRET')))
		).rejects.toThrow();
		expect(records[0]).toMatchObject({ outcome: 'error' });
		expect(JSON.stringify(records)).not.toContain('TOPSECRET');
	});
});

describe('sourceCall', () => {
	it('logs a miss and the call, then a hit, and never the ticker or the key', async () => {
		const records = capture();
		const fetch = sourceCall(
			'fmp',
			'peers',
			60_000,
			(symbol: string, _key: string) => symbol,
			async (symbol: string) => [symbol]
		);
		await fetch('AAPL', 'TOPSECRET');
		await fetch('AAPL', 'TOPSECRET');
		expect(records.map((r) => [r.event, r.result ?? r.outcome])).toEqual([
			['cache_lookup', 'miss'],
			['source_call', 'ok'],
			['cache_lookup', 'hit']
		]);
		expect(records[0]).toMatchObject({ source: 'fmp', operation: 'peers' });
		expect(JSON.stringify(records)).not.toMatch(/AAPL|TOPSECRET/);
	});
	it('remembers a failure, and says so on the next lookup without calling the source again', async () => {
		const records = capture();
		const fetch = sourceCall(
			'eulerpool',
			'quality',
			60_000,
			(symbol: string) => symbol,
			() => Promise.reject(new SourceError('unavailable', 'x'))
		);
		await expect(fetch('AAPL')).rejects.toThrow();
		await expect(fetch('AAPL')).rejects.toThrow();
		expect(records.map((r) => [r.event, r.result ?? r.outcome])).toEqual([
			['cache_lookup', 'miss'],
			['source_call', 'unavailable'],
			['cache_lookup', 'failed_recently']
		]);
	});
});
