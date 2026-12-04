import { describe, expect, it } from 'vitest';
import type { CompanyData } from '../companies';
import companies from '../data/companies.json';
import {
	MAX_COLUMNS,
	MAX_NEIGHBOURS,
	MIN_OVERLAP,
	isSmall,
	neighbours,
	peerScreen,
	selectionTotal
} from './peer-screen';

type Row = CompanyData['companies'][number];
const industries = ['Software', 'Computer Services', 'Semiconductor', 'Banks'] as const;
const countries = ['Netherlands', 'Germany', 'France', 'Belgium'] as const;

/** `n` companies of an industry in a country with a SIC code. */
const many = (n: number, industry: number, country: number, sic: string): Row[] =>
	Array.from({ length: n }, (_, i): Row => [`Co ${String(i)}`, `X:${String(i)}`, sic, industry, country, 0, 0, 0]);

const data: CompanyData = {
	generated: '2026-01-05',
	industries: [...industries],
	countries: [...countries],
	groups: ['Developed Europe'],
	sectors: ['Tech'],
	subGroups: ['x'],
	companies: [
		...many(12, 0, 0, '7372'), // Software, Netherlands
		...many(3, 0, 1, '7372'), // Software, Germany
		...many(4, 1, 1, '7372'), // Computer Services sharing 7372, Germany
		...many(2, 1, 2, '7373'), // Computer Services on its own code, France
		...many(1, 2, 0, '7372'), // Semiconductor sharing 7372, Netherlands
		...many(9, 2, 2, '3674'), // Semiconductor on its own code, France
		...many(7, 3, 0, '6020') // Banks share nothing
	]
};

describe('neighbours', () => {
	it("ranks the industries by their share of the chosen sector's SIC mix", () => {
		// every Software company has 7372, held by 15 Software, 4 Computer Services and 1 Semiconductor company
		expect(neighbours(data, 'Software')).toEqual([
			{ industry: 'Computer Services', overlap: 4 / 20 },
			{ industry: 'Semiconductor', overlap: 1 / 20 }
		]);
	});
	it('weighs a stray code by the few companies of the chosen sector that have it', () => {
		// Banks hold 500 of the 502 companies coded 1000, but only 2 of 100 Software companies have that code
		const banks = many(500, 3, 0, '1000');
		const stray: CompanyData = {
			...data,
			companies: [...many(98, 0, 0, '7372'), ...many(2, 0, 0, '1000'), ...banks]
		};
		expect(neighbours(stray, 'Software')).toEqual([{ industry: 'Banks', overlap: (2 / 100) * (500 / 502) }]);
		// with 1 in 200, the overlap is under MIN_OVERLAP and Banks is no neighbour
		const rarer: CompanyData = {
			...data,
			companies: [...many(199, 0, 0, '7372'), ...many(1, 0, 0, '1000'), ...banks]
		};
		expect(neighbours(rarer, 'Software')).toEqual([]);
		expect(MIN_OVERLAP).toBe(0.01);
	});
	it('does not let one stray code make Metals & Mining a neighbour of Semiconductor on the real list', () => {
		expect(neighbours(companies, 'Semiconductor').map((n) => n.industry)).not.toContain('Metals & Mining');
	});
	it('has none for an industry that shares no code, or one the list does not know', () => {
		expect(neighbours(data, 'Banks')).toEqual([]);
		expect(neighbours(data, 'Nonexistent')).toEqual([]);
	});
	it('keeps at most MAX_NEIGHBOURS on the real list', () => {
		const near = neighbours(companies, 'Software (System & Application)');
		expect(near.length).toBeGreaterThan(0);
		expect(near.length).toBeLessThanOrEqual(MAX_NEIGHBOURS);
		expect(near.map((n) => n.industry)).not.toContain('Software (System & Application)');
	});
});

describe('peerScreen', () => {
	it('counts the chosen sector and its neighbours by country of the set, largest country first', () => {
		const screen = peerScreen(data, 'Software', ['France', 'Germany', 'Netherlands', 'Belgium'], 'Netherlands');
		expect(screen?.columns.map((c) => [c.label, c.total, c.core])).toEqual([
			['Netherlands', 13, true],
			['France', 11, false],
			['Germany', 7, false]
		]);
		expect(screen?.rows).toEqual([
			{ industry: 'Software', core: true, overlap: null, cells: [12, 0, 3], total: 15 },
			{ industry: 'Computer Services', core: false, overlap: 0.2, cells: [0, 2, 4], total: 6 },
			{ industry: 'Semiconductor', core: false, overlap: 0.05, cells: [1, 9, 0], total: 10 }
		]);
		expect(screen?.emptyCountries).toBe(1);
	});
	it('counts only the set: a country outside it has no column, and the own country outside it is no core', () => {
		const screen = peerScreen(data, 'Software', ['Germany'], 'Netherlands');
		expect(screen?.columns).toEqual([{ label: 'Germany', countries: ['Germany'], core: false, total: 7 }]);
		expect(screen?.rows[0]?.cells).toEqual([3]);
	});
	it('is null for an industry the list does not know', () => {
		expect(peerScreen(data, 'Nonexistent', ['Germany'], null)).toBeNull();
	});
	it('folds the smaller countries into one column, keeping the own country', () => {
		const wide: CompanyData = {
			...data,
			countries: Array.from({ length: 14 }, (_, i) => `C${String(i).padStart(2, '0')}`),
			companies: Array.from({ length: 14 }, (_, i) => many(20 - i, 0, i, '7372')).flat()
		};
		const screen = peerScreen(wide, 'Software', wide.countries, 'C13');
		const labels = screen?.columns.map((c) => c.label) ?? [];
		expect(labels).toHaveLength(MAX_COLUMNS);
		expect(labels.slice(0, MAX_COLUMNS - 2)).toEqual(['C00', 'C01', 'C02', 'C03', 'C04', 'C05', 'C06', 'C07']);
		expect(labels.at(-2)).toBe('C13');
		expect(labels.at(-1)).toBe('Other countries (5)');
		expect(screen?.columns.at(-1)?.total).toBe(12 + 11 + 10 + 9 + 8);
		expect(screen?.rows[0]?.total).toBe(Array.from({ length: 14 }, (_, i) => 20 - i).reduce((a, b) => a + b, 0));
	});
	it('works on the real list for a Damodaran region', () => {
		const screen = peerScreen(companies, 'Semiconductor', ['Netherlands', 'Germany', 'France'], 'Netherlands');
		expect(screen?.rows[0]?.core).toBe(true);
		expect(screen?.columns.some((c) => c.core)).toBe(true);
	});
});

describe('selectionTotal and isSmall', () => {
	const screen = peerScreen(data, 'Software', ['France', 'Germany', 'Netherlands'], 'Netherlands');
	if (!screen) throw new Error('expected a screen');
	it('sums the ticked rows over the ticked columns', () => {
		expect(selectionTotal(screen, [true, false, false], [true, true, true])).toBe(15);
		expect(selectionTotal(screen, [true, true, false], [false, true, true])).toBe(9);
		expect(selectionTotal(screen, [false, false, false], [true, true, true])).toBe(0);
	});
	it('calls a count of 1 to 9 small, and 0 or 10 not', () => {
		expect([0, 1, 9, 10].map(isSmall)).toEqual([false, true, true, false]);
	});
});
