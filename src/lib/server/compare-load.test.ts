import { afterEach, describe, expect, it, vi } from 'vitest';

const fetchWorkbook = vi.hoisted(() => vi.fn());
vi.mock('./nyu', async (importOriginal) => ({ ...(await importOriginal<typeof import('./nyu')>()), fetchWorkbook }));

import { loadWorkbook } from './compare';
import { configureEvents, resetEvents } from './events';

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
	fetchWorkbook.mockReset();
});

describe('loadWorkbook events', () => {
	it('logs the download of a workbook as a source_call, and a second lookup as a hit', async () => {
		const records = capture();
		fetchWorkbook.mockResolvedValue({ updated: '2026-01-05', rows: [] });
		await loadWorkbook('vebitda', 'us');
		await loadWorkbook('vebitda', 'us');
		expect(records.map((r) => [r.event, r.result ?? r.outcome])).toEqual([
			['cache_lookup', 'miss'],
			['source_call', 'ok'],
			['cache_lookup', 'hit']
		]);
		expect(records[1]).toMatchObject({ source: 'nyu', operation: 'workbook', duration_ms: expect.any(Number) });
	});
	it('logs a failed download with the class of the error, never its text', async () => {
		const records = capture();
		fetchWorkbook.mockRejectedValue(new TypeError('fetch failed https://pages.stern.nyu.edu/x.xls'));
		await expect(loadWorkbook('pe', 'europe')).rejects.toThrow();
		expect(records[1]).toEqual({
			level: 'warn',
			event: 'source_call',
			source: 'nyu',
			operation: 'workbook',
			outcome: 'error',
			error_type: 'TypeError',
			duration_ms: expect.any(Number)
		});
		expect(JSON.stringify(records)).not.toContain('stern');
	});
});
