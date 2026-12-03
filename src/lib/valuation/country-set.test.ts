import { describe, expect, it } from 'vitest';
import real from '../data/companies.json';
import type { CompanyData } from '../companies';
import { REGIONS } from '../catalog';
import {
	MAX_SET_COUNTRIES,
	countriesOfRegion,
	countrySetView,
	listCountry,
	multiplesRegionOf,
	normaliseCountries,
	normaliseSetName,
	setCounts
} from './country-set';

const data: CompanyData = {
	generated: '2026-10-25',
	industries: ['Banks', 'Steel'],
	countries: ['Netherlands', 'India', 'United States', 'Brazil'],
	groups: ['Developed Europe', 'Emerging Markets', 'United States'],
	sectors: ['Financials', 'Materials'],
	subGroups: ['x'],
	companies: [
		['ABN', 'A', '6021', 0, 0, 0, 0, 0],
		['ING', 'I', '6022', 0, 0, 0, 0, 0],
		['Tata', 'T', '3312', 1, 1, 1, 1, 0],
		['US Steel', 'X', '3312', 1, 2, 2, 1, 0],
		['Itau', 'B', '6021', 0, 3, 1, 0, 0]
	]
};

describe('country to Damodaran region', () => {
	it('follows the company list, with India and China on their own', () => {
		expect(multiplesRegionOf(data)).toEqual({
			Netherlands: 'europe',
			India: 'india',
			'United States': 'us',
			Brazil: 'emerging'
		});
	});
	it('maps every country of the real file to a region the multiples have', () => {
		const ids = new Set(REGIONS.map((r) => r.id));
		const real_: CompanyData = real;
		for (const region of Object.values(multiplesRegionOf(real_))) expect(ids).toContain(region);
	});
	it('lists the countries of a region, all of them for global', () => {
		expect(countriesOfRegion(data, 'emerging')).toEqual(['Brazil']);
		expect(countriesOfRegion(data, 'global')).toEqual(['Brazil', 'India', 'Netherlands', 'United States']);
	});
});

describe('custom set input', () => {
	it('is deterministic: known, unique, sorted, capped', () => {
		expect(normaliseCountries([' India', 'Mars', 'Brazil', 'India'], data.countries)).toEqual(['Brazil', 'India']);
		const many = Array.from({ length: 30 }, (_, i) => `C${String(i).padStart(2, '0')}`);
		expect(normaliseCountries(many, many)).toHaveLength(MAX_SET_COUNTRIES);
		expect(normaliseSetName(null)).toBe('');
		expect(normaliseSetName('x'.repeat(100))).toHaveLength(60);
	});
	it('matches a profile country to the list', () => {
		expect(listCountry(data, 'Netherlands')).toBe('Netherlands');
		expect(listCountry(data, 'US')).toBe('United States');
		expect(listCountry(data, 'Atlantis')).toBeNull();
		expect(listCountry(data, null)).toBeNull();
	});
});

describe('counts and view', () => {
	it('counts the set and the region, within an industry when chosen', () => {
		expect(setCounts(data, ['Netherlands', 'Brazil'], 'europe', 'Banks')).toEqual({ inSet: 3, inRegion: 2 });
		expect(setCounts(data, ['India'], 'global', null)).toEqual({ inSet: 1, inRegion: 5 });
	});
	it('uses the region as the set unless custom countries are picked', () => {
		const nav = { region: 'europe', countries: [], setName: '', industry: 'Banks' };
		expect(countrySetView(data, nav, 'Netherlands')).toEqual({
			custom: false,
			label: 'Europe',
			countries: ['Netherlands'],
			company: { country: 'Netherlands', region: 'europe' },
			counts: { inSet: 2, inRegion: 2 }
		});
		const custom = countrySetView(data, { ...nav, countries: ['Brazil', 'Netherlands'], setName: 'Branches' }, null);
		expect(custom).toMatchObject({ custom: true, label: 'Branches', company: null, counts: { inSet: 3, inRegion: 2 } });
		expect(countrySetView(data, { ...nav, countries: ['Brazil'] }, 'US').label).toBe('Custom countries');
	});
});
