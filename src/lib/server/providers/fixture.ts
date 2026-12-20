// src/lib/server/providers/fixture.ts
// The fixtures of #221 (#230): for each provider and model, a sample of the shape its fetcher returns, recorded from a
// live call by `RECORD_FIXTURES=1 pnpm run check:sources`. The repository is public and the providers' data is theirs, so
// a fixture keeps the structure and none of the data: every number becomes 1, every text 'x' (a date, '2000-01-01'),
// a list is cut to two items, and null stays null. A statement's `lines` are field names, not data, and are kept.
// `fixtures.test.ts` runs each through the model's check. Pure.

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ITEMS = 2;

/** The structure of a value with its data removed. */
export function scrub(value: unknown, key = ''): unknown {
	if (value === null || typeof value === 'boolean') return value;
	if (typeof value === 'number') return 1;
	if (typeof value === 'string')
		return key === 'lines' || key === 'line' ? value : DATE.test(value) ? '2000-01-01' : 'x';
	if (Array.isArray(value)) {
		const items = key === 'lines' ? value : value.slice(0, ITEMS);
		return items.map((item: unknown) => scrub(item, key));
	}
	if (typeof value === 'object') {
		return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, scrub(v, k)]));
	}
	return null;
}
