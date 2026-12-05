// The NYU source on Effect (#240, ADR-016): what reaches the caller when something inside the program throws or the
// body breaks off. ADR-013 asks every source for a test that a parser bug carrying a URL (its mistake M9) arrives as
// "unavailable" without its text.
import { afterEach, describe, expect, it, vi } from 'vitest';

const read = vi.hoisted(() => vi.fn());
vi.mock('xlsx', async (actual) => {
	const real = await actual<typeof import('xlsx')>();
	return { ...real, read: (...args: Parameters<typeof real.read>) => (read(...args) as unknown) ?? real.read(...args) };
});

import { fetchWorkbook } from './nyu';
import { SourceError } from './source-error';
import { makeWorkbook } from './testing/make-workbook';

const URL_TEXT = 'https://pages.stern.nyu.edu/~adamodar/pc/datasets/pe.xls';
const ok = (body: BodyInit) => (async () => new Response(body, { status: 200 })) as typeof fetch;

afterEach(() => {
	read.mockReset();
});

describe('fetchWorkbook on Effect', () => {
	it('turns a parser bug that carries a URL into "unavailable", with the class name only (M9)', async () => {
		read.mockImplementation(() => {
			throw new TypeError(`Cannot read properties of undefined, reading ${URL_TEXT}`);
		});
		const error: unknown = await fetchWorkbook('pe', 'us', ok(new Uint8Array([1, 2, 3]))).catch((e: unknown) => e);
		expect(error).toBeInstanceOf(SourceError);
		expect(error).toMatchObject({ kind: 'unavailable', message: 'NYU data is unavailable', detail: 'TypeError' });
		expect(`${String(error)} ${JSON.stringify(error)}`).not.toContain('stern');
	});
	it('says the response could not be read when the body breaks off, without the reason’s text', async () => {
		const broken = new ReadableStream<Uint8Array>({
			pull(controller) {
				controller.error(new Error(`socket hang up ${URL_TEXT}`));
			}
		});
		const error: unknown = await fetchWorkbook('pe', 'us', ok(broken)).catch((e: unknown) => e);
		expect(error).toMatchObject({ kind: 'unavailable', message: 'NYU response could not be read', detail: 'Error' });
		expect(String(error)).not.toContain('stern');
	});
	it('still parses a real workbook through the mocked module', async () => {
		const bytes = makeWorkbook({ header: ['Industry Name', 'Number of firms', 'Current PE'], rows: [['Steel', 3, 9]] });
		await expect(fetchWorkbook('pe', 'us', ok(bytes))).resolves.toMatchObject({ rows: [{ industry: 'Steel' }] });
	});
});
