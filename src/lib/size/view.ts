import { get } from '../at';
import type { CompanyData } from '../companies';
import { gdpOf, gdpValues, gdpYearRange, type GdpData } from '../gdp';
import {
	COUNTRY_FILL,
	crossCell,
	countBy,
	dominantSector,
	regionFill,
	regionOf,
	regionStrong,
	sectorFill,
	sectorStrong,
	shareOfGlobal,
	topIds,
	type CrossCell,
	type Shares
} from './size';
import { bandOf, type Banded } from './bands';
import type { SizeNav } from './nav';
import type { TreemapItem } from './treemap';

/** How many items the bars show when nothing is selected. */
export const TOP_N = 10;

/** A GDP value is marked as dated when its year is this many years or more before the newest year in the data. */
export const STALE_YEARS = 3;

export interface CountriesView {
	readonly measureLabel: string;
	/** The global total the percentages refer to: all companies, or the World Bank world GDP. */
	readonly total: number;
	/** Every country with a value for the measure, largest first. */
	readonly tiles: readonly TreemapItem[];
	/** The band of `tiles` the treemap shows (`nav.band`, clamped), with the smaller countries as one "more" tile. */
	readonly banded: Banded;
	/** The selected countries (or the largest ten) against the global total. */
	readonly shares: Shares;
	/** The industries of the selected countries, by company count; null when no country is selected. */
	readonly breakdown: readonly TreemapItem[] | null;
	/** The global company count, the denominator for `breakdown`. */
	readonly breakdownTotal: number;
	/** One country and one industry together. */
	readonly cross: CrossCell | null;
	/** What the GDP numbers are; null for the company measure. */
	readonly gdpNote: string | null;
	/** The Damodaran regions of the countries in `tiles`, with their strong colour and total: the treemap legend. */
	readonly legend: readonly { readonly region: string; readonly fill: string; readonly value: number }[];
	/** How many countries `tiles` holds and what share of `total` they add up to (the rest is countries not in the list). */
	readonly coverage: { readonly count: number; readonly percent: number };
	/** Countries whose latest GDP is dated (see `STALE_YEARS`), with the year; empty for the company measure. */
	readonly stale: readonly { readonly country: string; readonly year: number }[];
}

/** One country and one industry together, when exactly one of each is selected. */
function crossOf(data: CompanyData, nav: SizeNav): CrossCell | null {
	const [country, ...otherCountries] = nav.countries;
	const [industry, ...otherIndustries] = nav.industries;
	if (country === undefined || industry === undefined || otherCountries.length > 0 || otherIndustries.length > 0)
		return null;
	return crossCell(data, country, industry);
}

const tilesOf = (values: Record<string, number>, fill: (id: string) => string): TreemapItem[] =>
	Object.entries(values)
		.filter(([, v]) => v > 0)
		.map(([id, value]) => ({ id, label: id, value, fill: fill(id) }))
		.sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));

export function countriesView(data: CompanyData, gdp: GdpData, nav: SizeNav): CountriesView {
	const gdpMeasure = nav.measure === 'gdp';
	const values = gdpMeasure
		? gdpValues(gdp, data.countries)
		: countBy(data, 'country', { industries: nav.industries, sectors: nav.sectors });
	const total = gdpMeasure ? gdp.world.value : data.companies.length;
	const selected = nav.countries.length > 0 ? nav.countries : topIds(values, TOP_N);

	const sectorOf = dominantSector(data);
	// GDP has no industry split, so the industry breakdown belongs to the companies measure only
	const breakdown =
		nav.countries.length > 0 && !gdpMeasure
			? tilesOf(countBy(data, 'industry', { countries: nav.countries, sectors: nav.sectors }), (industry) =>
					sectorFill(get(sectorOf, industry))
				)
			: null;
	const cross = crossOf(data, nav);

	const [from, to] = gdpYearRange(gdp);
	const missing = data.countries.filter((c) => !(c in values));
	const gdpNote = gdpMeasure
		? `GDP in current US$, the latest value per country (${from === to ? from : `${from} to ${to}`}). Source: World Bank, indicator NY.GDP.MKTP.CD, CC BY 4.0.` +
			(missing.length > 0 ? ` No GDP for: ${missing.join(', ')}.` : '')
		: null;

	const region = regionOf(data);
	const stale = gdpMeasure ? staleGdp(gdp, Object.keys(values), to) : [];
	const staleYear = new Map(stale.map((s) => [s.country, s.year]));
	const tiles = tilesOf(values, (country) => (region[country] ? regionFill(region[country]) : COUNTRY_FILL)).map(
		(t) => {
			const year = staleYear.get(t.id);
			return year === undefined ? t : { ...t, label: `${t.label} (${String(year)})` };
		}
	);
	const covered = tiles.reduce((sum, t) => sum + t.value, 0);
	return {
		measureLabel: gdpMeasure ? 'GDP' : 'companies',
		total,
		tiles,
		banded: bandOf(tiles, nav.band, (n) => `${n} smaller countries`),
		shares: shareOfGlobal(values, selected, total),
		breakdown,
		breakdownTotal: data.companies.length,
		cross,
		gdpNote,
		legend: regionLegend(tiles, region),
		coverage: { count: tiles.length, percent: total > 0 ? (100 * covered) / total : 0 },
		stale
	};
}

/** The regions present in `tiles`, largest total first. */
function regionLegend(
	tiles: readonly TreemapItem[],
	region: Readonly<Record<string, string>>
): CountriesView['legend'] {
	const totals = new Map<string, number>();
	for (const t of tiles) {
		const r = region[t.id];
		if (r !== undefined) totals.set(r, (totals.get(r) ?? 0) + t.value);
	}
	return [...totals]
		.map(([name, value]) => ({ region: name, fill: regionStrong(name), value }))
		.sort((a, b) => b.value - a.value || a.region.localeCompare(b.region));
}

/** Countries whose latest GDP year is `STALE_YEARS` or more before `newest`, oldest first. */
function staleGdp(gdp: GdpData, countries: readonly string[], newest: number): CountriesView['stale'] {
	return countries
		.flatMap((country) => {
			const year = gdpOf(gdp, country)?.year;
			return year !== undefined && newest - year >= STALE_YEARS ? [{ country, year }] : [];
		})
		.sort((a, b) => a.year - b.year || a.country.localeCompare(b.country));
}

export interface IndustriesView {
	readonly measureLabel: string;
	/** All companies: the global total the percentages refer to. */
	readonly total: number;
	/** Every industry with companies, coloured by its sector, largest first. */
	readonly tiles: readonly TreemapItem[];
	/** The band of `tiles` the treemap shows (`nav.band`, clamped), with the smaller industries as one "more" tile. */
	readonly banded: Banded;
	/** The sectors present in `tiles`, with their strong colour and company count: the legend, the block headers and the drill-down links. */
	readonly legend: readonly { readonly sector: string; readonly fill: string; readonly value: number }[];
	/** The selected industries (or the largest ten) against the global total. */
	readonly shares: Shares;
	/** The countries of the selected industries, by company count; null when no industry is selected. */
	readonly breakdown: readonly TreemapItem[] | null;
	readonly cross: CrossCell | null;
}

export function industriesView(data: CompanyData, nav: SizeNav): IndustriesView {
	const values = countBy(data, 'industry', { countries: nav.countries, sectors: nav.sectors });
	const total = data.companies.length;
	const sectorOf = dominantSector(data);
	const tiles = tilesOf(values, (industry) => sectorFill(get(sectorOf, industry))).map((t) => ({
		...t,
		group: get(sectorOf, t.id)
	}));
	const legendCounts = new Map<string, number>();
	for (const t of tiles) legendCounts.set(t.group, (legendCounts.get(t.group) ?? 0) + t.value);
	const legend = [...legendCounts]
		.map(([sector, value]) => ({ sector, fill: sectorStrong(sector), value }))
		.sort((a, b) => b.value - a.value || a.sector.localeCompare(b.sector));
	const selected = nav.industries.length > 0 ? nav.industries : topIds(values, TOP_N);
	const breakdown =
		nav.industries.length > 0
			? tilesOf(countBy(data, 'country', { industries: nav.industries, sectors: nav.sectors }), () => COUNTRY_FILL)
			: null;
	const cross = crossOf(data, nav);
	return {
		measureLabel: 'companies',
		total,
		tiles,
		banded: bandOf(tiles, nav.band, (n) => `${n} smaller industries`),
		legend,
		shares: shareOfGlobal(values, selected, total),
		breakdown,
		cross
	};
}
