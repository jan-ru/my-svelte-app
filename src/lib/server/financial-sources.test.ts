import { describe, expect, it } from 'vitest';
import { CAPABILITIES, SOURCES, sourceCan } from '../source';
import { fetchersOf } from './financial-sources';

// Served by every source, or (priceTarget) part of a tab whose capability is listed instead.
const ALWAYS = new Set(['statement', 'profile', 'prices', 'priceTarget']);

describe('SOURCE_CAPABILITIES', () => {
	for (const { id } of SOURCES) {
		it(`matches the fetchers ${id} has`, () => {
			const fetchers = fetchersOf(id);
			for (const capability of CAPABILITIES) {
				expect({ capability, has: capability in fetchers }).toEqual({ capability, has: sourceCan(id, capability) });
			}
		});
		it(`names every optional fetcher ${id} has`, () => {
			const extra = Object.keys(fetchersOf(id)).filter((k) => !ALWAYS.has(k));
			for (const k of extra) expect(CAPABILITIES).toContain(k);
		});
	}
});
