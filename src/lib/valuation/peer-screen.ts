// The peer-group screen (#205): how many companies of the NYU company list sit in the chosen sector and its
// neighbours, by country of the valuation's country set. A neighbour is a Damodaran industry whose companies share SIC
// codes with the chosen one, ranked by how much of the chosen sector's SIC mix it holds: the same company-to-industry
// mapping the classification page traces. Pure.
import { at } from '../at';
import type { CompanyData } from '../companies';

/** A cell or a selection with fewer companies than this is a small sample. */
export const SMALL_SAMPLE = 10;
/** At most this many neighbouring sectors under the chosen one. */
export const MAX_NEIGHBOURS = 5;
/** At most this many country columns; the rest of the set is one "Other countries" column. */
export const MAX_COLUMNS = 10;

/** A neighbour must overlap the chosen sector by at least this share. */
export const MIN_OVERLAP = 0.01;

/**
 * A sector neighbouring the chosen one. `overlap` is the share of the chosen sector's SIC mix that the neighbour holds:
 * the sum over the chosen sector's SIC codes of (its share of the chosen sector's companies) × (the neighbour's share
 * of the companies with that code). A stray code held by one company weighs next to nothing.
 */
export interface Neighbour {
	readonly industry: string;
	readonly overlap: number;
}
export interface ScreenRow {
	readonly industry: string;
	/** The chosen sector, rather than a neighbour. */
	readonly core: boolean;
	/** For a neighbour, its overlap with the chosen sector (`Neighbour.overlap`); null for the chosen sector. */
	readonly overlap: number | null;
	/** Companies per column, in the order of `columns`. */
	readonly cells: readonly number[];
	readonly total: number;
}

export interface ScreenColumn {
	readonly label: string;
	/** The set's countries this column counts: one, or several for "Other countries". */
	readonly countries: readonly string[];
	/** The company's own country. */
	readonly core: boolean;
	readonly total: number;
}

export interface PeerScreen {
	readonly industry: string;
	readonly rows: readonly ScreenRow[];
	readonly columns: readonly ScreenColumn[];
	/** Countries of the set without a company in any row; left out of the columns. */
	readonly emptyCountries: number;
}

/** Tallies per SIC code: companies of every industry with that code, and of each industry. */
function bySic(data: CompanyData): ReadonlyMap<string, { all: number; of: Map<number, number> }> {
	const out = new Map<string, { all: number; of: Map<number, number> }>();
	for (const c of data.companies) {
		if (c[2] === '') continue;
		const entry = out.get(c[2]) ?? { all: 0, of: new Map<number, number>() };
		entry.all++;
		entry.of.set(c[3], (entry.of.get(c[3]) ?? 0) + 1);
		out.set(c[2], entry);
	}
	return out;
}

/** The Damodaran industries that overlap `industry` in SIC codes by at least `MIN_OVERLAP`, most overlap first, then by name. */
export function neighbours(data: CompanyData, industry: string, max = MAX_NEIGHBOURS): readonly Neighbour[] {
	const core = data.industries.indexOf(industry);
	if (core < 0) return [];
	const codes = [...bySic(data).values()].filter((e) => (e.of.get(core) ?? 0) > 0);
	const coreTotal = codes.reduce((sum, e) => sum + (e.of.get(core) ?? 0), 0);
	const overlap = new Map<number, number>();
	for (const e of codes) {
		const weight = (e.of.get(core) ?? 0) / coreTotal;
		for (const [index, n] of e.of) {
			if (index !== core) overlap.set(index, (overlap.get(index) ?? 0) + (weight * n) / e.all);
		}
	}
	return [...overlap]
		.filter(([, share]) => share >= MIN_OVERLAP)
		.map(([index, share]) => ({ industry: at(data.industries, index), overlap: share }))
		.sort((a, b) => b.overlap - a.overlap || a.industry.localeCompare(b.industry))
		.slice(0, max);
}
/** Companies per (industry index, country), for the given industries only. */
function countsOf(
	data: CompanyData,
	industries: ReadonlySet<number>
): ReadonlyMap<number, ReadonlyMap<string, number>> {
	const out = new Map<number, Map<string, number>>();
	for (const c of data.companies) {
		if (!industries.has(c[3])) continue;
		const country = at(data.countries, c[4]);
		const row = out.get(c[3]) ?? new Map<string, number>();
		row.set(country, (row.get(country) ?? 0) + 1);
		out.set(c[3], row);
	}
	return out;
}

/** The columns: the set's countries that have companies, largest first; past `MAX_COLUMNS`, one "Other countries" column. The own country always keeps a column. */
function columnsOf(
	setCountries: readonly string[],
	totals: ReadonlyMap<string, number>,
	own: string | null
): { readonly columns: readonly ScreenColumn[]; readonly empty: number } {
	const present = setCountries
		.filter((c) => (totals.get(c) ?? 0) > 0)
		.toSorted((a, b) => (totals.get(b) ?? 0) - (totals.get(a) ?? 0) || a.localeCompare(b));
	const room = present.length > MAX_COLUMNS ? MAX_COLUMNS - 1 : present.length;
	const largest = present.slice(0, room);
	// the own country takes the last place when it is too small to make the cut on its own
	const shown =
		own !== null && present.includes(own) && !largest.includes(own) ? [...largest.slice(0, room - 1), own] : largest;
	const rest = present.filter((c) => !shown.includes(c));
	const column = (country: string): ScreenColumn => ({
		label: country,
		countries: [country],
		core: country === own,
		total: totals.get(country) ?? 0
	});
	const other: readonly ScreenColumn[] =
		rest.length > 0
			? [
					{
						label: `Other countries (${String(rest.length)})`,
						countries: rest,
						core: false,
						total: rest.reduce((sum, c) => sum + (totals.get(c) ?? 0), 0)
					}
				]
			: [];
	return { columns: [...shown.map(column), ...other], empty: setCountries.length - present.length };
}

/**
 * The screen for `industry` over the country set `setCountries`: the chosen sector and its neighbours down the side,
 * the set's countries across. `own` is the company's country in the list's naming, marked as the core column. Null
 * when the list does not know the industry.
 */
export function peerScreen(
	data: CompanyData,
	industry: string,
	setCountries: readonly string[],
	own: string | null
): PeerScreen | null {
	const core = data.industries.indexOf(industry);
	if (core < 0) return null;
	const near = neighbours(data, industry);
	const indexes = [core, ...near.map((n) => data.industries.indexOf(n.industry))];
	const counts = countsOf(data, new Set(indexes));
	const inSet = new Set(setCountries);
	const totals = new Map<string, number>();
	for (const row of counts.values()) {
		for (const [country, n] of row) if (inSet.has(country)) totals.set(country, (totals.get(country) ?? 0) + n);
	}
	const { columns, empty } = columnsOf(setCountries, totals, own !== null && inSet.has(own) ? own : null);
	const rows = indexes.map((index, i): ScreenRow => {
		const byCountry = counts.get(index);
		const cells = columns.map((col) => col.countries.reduce((sum, c) => sum + (byCountry?.get(c) ?? 0), 0));
		return {
			industry: at(data.industries, index),
			core: i === 0,
			overlap: i === 0 ? null : at(near, i - 1).overlap,
			cells,
			total: cells.reduce((sum, n) => sum + n, 0)
		};
	});
	return { industry, rows, columns, emptyCountries: empty };
}

/** The companies in the ticked rows and columns. */
export function selectionTotal(screen: PeerScreen, rows: readonly boolean[], columns: readonly boolean[]): number {
	return screen.rows.reduce(
		(sum, row, r) =>
			rows[r] === true ? sum + row.cells.reduce((s, n, c) => (columns[c] === true ? s + n : s), 0) : sum,
		0
	);
}

/** A count that is a small sample: some companies, but fewer than `SMALL_SAMPLE`. */
export const isSmall = (n: number): boolean => n > 0 && n < SMALL_SAMPLE;
