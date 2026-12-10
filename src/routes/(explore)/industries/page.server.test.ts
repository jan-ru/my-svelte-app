import { describe, expect, it, vi } from 'vitest';
import companies from '#lib/data/companies.json';
import { load } from './+page.server';
import { at } from '#lib/at';

type Data = {
	nav: { industries: string[]; sectors: string[] };
	view: { tiles: unknown[]; breakdown: unknown; total: number; banded: { band: { index: number } } };
};
const run = async (query: string, interactive: boolean) =>
	(await load({
		url: new URL(`http://x.test/industries${query}`),
		locals: { authed: interactive, interactive },
		setHeaders: vi.fn()
	} as unknown as Parameters<typeof load>[0])) as unknown as Data;

describe('industries loader', () => {
	it('follows the band for anonymous visitors too, and only the band', async () => {
		const zoomed = await run('?band=2&industry=Steel&country=Japan', false);
		expect(zoomed).toEqual(await run('?band=2', false));
		expect(zoomed.nav.industries).toEqual([]);
		expect(zoomed.view.banded.band.index).toBe(2);
	});
	it('gives anonymous visitors the default view, whatever the query says', async () => {
		const plain = await run('', false);
		const asked = await run('?industry=Steel&sector=Materials&country=Japan', false);
		expect(asked).toEqual(plain);
		expect(plain.view.tiles).toHaveLength(94);
		expect(plain.view.breakdown).toBeNull();
	});
	it('applies the query for logged-in requests', async () => {
		const name = at(companies.industries, 0);
		const one = await run(`?industry=${encodeURIComponent(name)}`, true);
		expect(one.nav.industries).toEqual([name]);
		expect(one.view.breakdown).not.toBeNull();
		const materials = await run('?sector=Materials', true);
		expect(materials.nav.sectors).toEqual(['Materials']);
		expect(materials.view.tiles.length).toBeLessThan(94);
	});
	it('asks for a day of public caching, on an anonymous and an interactive request alike', async () => {
		for (const interactive of [false, true]) {
			const setHeaders = vi.fn();
			await load({
				url: new URL('http://x.test/industries'),
				locals: { authed: interactive, interactive },
				setHeaders
			} as unknown as Parameters<typeof load>[0]);
			expect(setHeaders).toHaveBeenCalledWith({
				'cache-control': 'public, s-maxage=86400, stale-while-revalidate=86400'
			});
		}
	});
});
