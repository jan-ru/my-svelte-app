import { describe, expect, it } from 'vitest';
import { MULTIPLES, REGIONS, type Family } from '../catalog';
import { DEFAULT_SELECTION } from '../params';
import { fetchWorkbook, pickColumn, type WorkbookData } from './nyu';

// Fetches the real NYU files. Run with `pnpm run check:data`, e.g. each January.
const books = new Map<string, Promise<WorkbookData>>();
function load(family: Family, regionId: string): Promise<WorkbookData> {
	const key = `${family}:${regionId}`;
	const book = books.get(key) ?? fetchWorkbook(family, regionId);
	books.set(key, book);
	return book;
}

describe('live NYU data', () => {
	// one test with a literal title, so a spec can cite it; each pair is checked softly, so a run names every failure
	it('every multiple resolves in every region', async () => {
		for (const region of REGIONS) {
			for (const multiple of MULTIPLES) {
				const pair = `${multiple.id} for ${region.id}`;
				const column = pickColumn(await load(multiple.family, region.id), multiple.column, multiple.group);
				const numeric = [...column.values()].filter((c) => c.value !== null).length;
				expect.soft(numeric, pair).toBeGreaterThanOrEqual(20);
				expect.soft(column.has('Total Market'), pair).toBe(true);
			}
		}
	});

	it('default industries exist in the US pe column', async () => {
		const pe = MULTIPLES.find((m) => m.id === 'pe_trailing')!;
		const column = pickColumn(await load(pe.family, 'us'), pe.column, pe.group);
		for (const name of DEFAULT_SELECTION.industries) {
			expect(column.has(name), name).toBe(true);
		}
	});
});
