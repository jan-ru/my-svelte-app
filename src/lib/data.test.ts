import { describe, expect, it } from 'vitest';
import companies from './data/companies.json';
import crosswalk from './data/crosswalk.json';

// The generated JSON is typed by the declarations next to it (*.d.json.ts), so check that it really has that shape.
const people = companies;
const xw = crosswalk;

describe('companies.json', () => {
	it('has a plausible number of companies', () => {
		expect(people.companies.length).toBeGreaterThan(40_000);
	});

	// Checked with plain code and one expect at the end: an expect per field of ~48,000 rows took over a second (#215),
	// and the list shows every bad row at once instead of stopping at the first.
	it('has well-formed rows with indices that exist', () => {
		const bad = people.companies.filter(
			([name, ticker, sic, industry, country, region, sector, subGroup]) =>
				name === '' ||
				typeof ticker !== 'string' ||
				!/^(\d{4})?$/.test(sic) ||
				people.industries[industry] === undefined ||
				people.countries[country] === undefined ||
				people.groups[region] === undefined ||
				people.sectors[sector] === undefined ||
				people.subGroups[subGroup] === undefined
		);
		expect(bad).toEqual([]);
	});

	it('has no duplicate dictionary entries', () => {
		for (const list of [people.industries, people.countries, people.groups, people.sectors, people.subGroups]) {
			expect(new Set(list).size).toBe(list.length);
		}
	});
});

describe('crosswalk.json', () => {
	it('has every table filled in', () => {
		for (const table of [
			xw.sbi25,
			xw.sbi25ToNace2,
			xw.nace2ToIsic4,
			xw.isic4ToIsic31,
			xw.isic31ToNaics,
			xw.naicsToSic,
			xw.sicTitles,
			xw.damodaran
		]) {
			expect(Object.keys(table).length).toBeGreaterThan(50);
		}
	});

	it('links every SBI class to NACE codes', () => {
		for (const code of Object.keys(xw.sbi25ToNace2)) {
			expect(xw.sbi25[code], code).toBeDefined();
			expect(xw.sbi25ToNace2[code]?.length).toBeGreaterThan(0);
		}
	});

	it('lists real industries with positive company counts', () => {
		for (const list of Object.values(xw.damodaran)) {
			for (const [industry, count] of list) {
				expect(industry).not.toBe('');
				expect(count).toBeGreaterThan(0);
			}
		}
	});

	it('uses the same industries as the company list', () => {
		const known = new Set(people.industries);
		for (const list of Object.values(xw.damodaran)) {
			for (const [industry] of list) expect(known.has(industry), industry).toBe(true);
		}
	});
});
