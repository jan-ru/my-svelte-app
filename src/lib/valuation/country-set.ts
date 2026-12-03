// The country set of a valuation: one Damodaran region, or countries the analyst picks (for example where the
// company has branches). Damodaran publishes multiples per region only, so a custom set has no published figure: the
// sector row keeps the region's, and the set is used to count the companies it covers. Pure.
import { at } from '../at';
import { REGIONS } from '../catalog';
import type { CompanyData } from '../companies';

/** At most this many custom countries. */
export const MAX_SET_COUNTRIES = 20;
/** The longest name a custom set may have. */
export const MAX_SET_NAME = 60;

/** The company-list region of each Damodaran multiples region it maps onto; India and China have their own files. */
const BY_GROUP: Readonly<Record<string, string>> = {
	'United States': 'us',
	'Developed Europe': 'europe',
	Japan: 'japan',
	'Australia, NZ and Canada': 'anz-canada',
	'Emerging Markets': 'emerging'
};
const OWN_FILE: Readonly<Record<string, string>> = { India: 'india', China: 'china' };

/** The Damodaran multiples region (an id from `REGIONS`, never 'global') a country of the company list belongs to. */
export function multiplesRegionOf(data: CompanyData): Readonly<Record<string, string>> {
	const out: Record<string, string> = {};
	for (const c of data.companies) {
		const country = at(data.countries, c[4]);
		out[country] ??= OWN_FILE[country] ?? BY_GROUP[at(data.groups, c[5])] ?? 'global';
	}
	return out;
}

/** The countries a region covers, alphabetical; 'global' covers every country. */
export function countriesOfRegion(data: CompanyData, region: string): readonly string[] {
	const map = multiplesRegionOf(data);
	return data.countries.filter((c) => region === 'global' || map[c] === region).toSorted((a, b) => a.localeCompare(b));
}

export const regionLabel = (id: string): string => REGIONS.find((r) => r.id === id)?.label ?? id;

/** Known countries only, without duplicates, alphabetical and capped, so the same input always gives the same set. */
export function normaliseCountries(raw: readonly string[], known: readonly string[]): readonly string[] {
	const valid = new Set(known);
	return [...new Set(raw.map((c) => c.trim()))]
		.filter((c) => valid.has(c))
		.sort((a, b) => a.localeCompare(b))
		.slice(0, MAX_SET_COUNTRIES);
}

/** A custom set's name, trimmed and capped; '' when none was given. */
export const normaliseSetName = (raw: string | null): string => (raw ?? '').trim().slice(0, MAX_SET_NAME);

/**
 * The company list's own name for a company's country as a source gives it: a full name the list knows ("Netherlands"),
 * or "US" as FMP writes it. Null when it cannot be matched.
 */
export function listCountry(data: CompanyData, raw: string | null): string | null {
	const name = raw?.trim() ?? '';
	if (data.countries.includes(name)) return name;
	if (name === 'US' || name === 'USA' || name === 'United States of America') return 'United States';
	return null;
}

export interface SetCounts {
	/** Companies in the set's countries, in the chosen industry when there is one. */
	readonly inSet: number;
	/** The same, in the Damodaran region the sector row uses, for comparison. */
	readonly inRegion: number;
}

/** How many companies of the list (in `industry`, when given) are in `countries` and in `region`. */
export function setCounts(
	data: CompanyData,
	countries: readonly string[],
	region: string,
	industry: string | null
): SetCounts {
	const industryIndex = industry === null ? -1 : data.industries.indexOf(industry);
	const inSetCountries = new Set(countries);
	const map = multiplesRegionOf(data);
	let inSet = 0;
	let inRegion = 0;
	for (const c of data.companies) {
		if (industry !== null && c[3] !== industryIndex) continue;
		const country = at(data.countries, c[4]);
		if (inSetCountries.has(country)) inSet++;
		if (region === 'global' || map[country] === region) inRegion++;
	}
	return { inSet, inRegion };
}

/** What the page shows about the country set. */
export interface CountrySetView {
	readonly custom: boolean;
	/** The set's label: its name, or the region's. */
	readonly label: string;
	readonly countries: readonly string[];
	/** The company's own country in the list's naming, and the Damodaran region it falls in; null when unknown. */
	readonly company: { readonly country: string; readonly region: string } | null;
	readonly counts: SetCounts;
}

/** The country set of a valuation: the custom countries when any are picked, otherwise the region's countries. */
export function countrySetView(
	data: CompanyData,
	nav: {
		readonly region: string;
		readonly countries: readonly string[];
		readonly setName: string;
		readonly industry: string | null;
	},
	profileCountry: string | null
): CountrySetView {
	const custom = nav.countries.length > 0;
	const countries = custom ? nav.countries : countriesOfRegion(data, nav.region);
	const own = listCountry(data, profileCountry);
	const region = own === null ? undefined : multiplesRegionOf(data)[own];
	return {
		custom,
		label: custom ? nav.setName || 'Custom countries' : regionLabel(nav.region),
		countries,
		company: own !== null && region !== undefined ? { country: own, region } : null,
		counts: setCounts(data, countries, nav.region, nav.industry)
	};
}
