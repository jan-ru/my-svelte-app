import { describe, expect, it, vi } from 'vitest';
import { load } from './+page.server';

type Data = {
	q: string;
	industry: string;
	dir: string;
	trace: unknown;
	reverse: unknown;
	naceResults: readonly { code: string; sbi25: readonly { code: string }[] }[];
};
const run = async (query: string, interactive: boolean) =>
	(await load({
		url: new URL(`http://x.test/classification${query}`),
		locals: { authed: interactive, interactive },
		setHeaders: vi.fn()
	} as unknown as Parameters<typeof load>[0])) as unknown as Data;

describe('classification loader', () => {
	it('ignores search, code and industry for anonymous visitors', async () => {
		const asked = await run('?q=bank&code=64&industry=Banks%20(Regional)', false);
		expect(asked).toEqual(await run('', false));
		expect(asked.q).toBe('');
		expect(asked.industry).toBe('');
		expect(asked.trace).toBeNull();
	});
	it('opens the reverse tab for anyone who asks, and for a logged-in industry lookup', async () => {
		expect((await run('', false)).dir).toBe('forward');
		expect((await run('?dir=reverse', false)).dir).toBe('reverse');
		expect((await run('?dir=other', false)).dir).toBe('forward');
		expect((await run('?industry=Software%20(Internet)', true)).dir).toBe('reverse');
	});
	it('searches for logged-in requests', async () => {
		expect((await run('?q=bank', true)).q).toBe('bank');
	});
	it('finds NACE Rev. 2 codes for logged-in requests, never for anonymous ones', async () => {
		const hits = (await run('?q=64.19', true)).naceResults;
		expect(hits.map((h) => h.code)).toContain('6419');
		expect(hits.find((h) => h.code === '6419')?.sbi25.length).toBeGreaterThan(0);
		expect((await run('?q=64.19', false)).naceResults).toEqual([]);
	});
});
