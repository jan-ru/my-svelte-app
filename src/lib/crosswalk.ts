import { get } from './at';

export interface Crosswalk {
	readonly generated: string;
	readonly companies: number;
	readonly sbi25: Readonly<Record<string, { level: number; section: string; nl: string; en: string }>>;
	readonly sbi25ToNace2: Readonly<Record<string, readonly string[]>>;
	readonly nace2Titles: Readonly<Record<string, string>>;
	readonly nace2ToIsic4: Readonly<Record<string, string>>;
	readonly isic4ToIsic31: Readonly<Record<string, readonly string[]>>;
	readonly isic31Titles: Readonly<Record<string, string>>;
	readonly isic31ToNaics: Readonly<Record<string, readonly string[]>>;
	readonly naicsTitles: Readonly<Record<string, string>>;
	readonly naicsToSic: Readonly<Record<string, readonly string[]>>;
	readonly sicTitles: Readonly<Record<string, string>>;
	/** Company SIC codes that are group codes (6020), mapped to the real SIC codes of the group. */
	readonly sicAlias: Readonly<Record<string, readonly string[]>>;
	/** SIC -> [industry, company count], largest first. */
	readonly damodaran: Readonly<Record<string, readonly (readonly [string, number])[]>>;
}

export interface Item {
	readonly code: string;
	readonly title: string;
}

export interface Match {
	readonly industry: string;
	readonly companies: number;
	readonly share: number;
}

export interface Trace {
	readonly start: Item;
	/** SBI 2025 classes (4 digits, equal to NACE Rev. 2.1) under the chosen code. */
	readonly nace21: readonly Item[];
	/** NACE Rev. 2 = SBI 2008 classes, with the Dutch SBI 2008 title (the CBS conversion table has no English one). */
	readonly nace2: readonly Item[];
	/** Each NACE Rev. 2.1 class with the NACE Rev. 2 classes it corresponds to, for the two revisions side by side. */
	readonly nace: readonly NacePair[];
	/** ISIC Rev. 4 classes; a NACE class is an ISIC class or a subdivision of one. */
	readonly isic4: readonly Item[];
	readonly isic31: readonly Item[];
	readonly naics: readonly Item[];
	readonly sic: readonly Item[];
	readonly damodaran: readonly Match[];
}

/** A NACE Rev. 2.1 class and the NACE Rev. 2 classes it corresponds to (titles of Rev. 2 are Dutch). */
export interface NacePair {
	readonly nace21: Item;
	readonly nace2: readonly Item[];
}

/** A NACE Rev. 2 class found by search, with the SBI 2025 (= NACE Rev. 2.1) classes it leads to. */
export interface NaceHit extends Item {
	readonly sbi25: readonly Item[];
}

export const MAX_RESULTS = 20;

/** Which tab of /classification is open: SBI to Damodaran, or back. */
export type Direction = 'forward' | 'reverse';

/** Names of the SBI 2025 levels, by `level` (1 = section letter, 4 = four-digit class). */
export const SBI_LEVELS: Readonly<Record<number, string>> = { 1: 'Section', 2: 'Division', 3: 'Group', 4: 'Class' };

export interface Hit extends Item {
	/** 1 = section, 2 = division, 3 = group, 4 = class. */
	readonly level: number;
}

const uniq = <T>(values: T[]): T[] => [...new Set(values)];
const sortByCode = (items: Item[]): Item[] => items.sort((a, b) => a.code.localeCompare(b.code));

/** The part of a title before an exclusion such as "…, except software publishing". */
const mainPart = (title: string): string => title.split(/,?\s+except\b/)[0] ?? title;

/**
 * How well an SBI entry matches, lower is better, or null for no match: 0 the exact code, 1 a code prefix, 2 the
 * phrase in the title outside an "except" clause, 3 every word there, 4 every word anywhere in the English or Dutch title.
 */
export function matchRank(code: string, en: string, nl: string, query: string): number | null {
	const q = query.trim().toLowerCase();
	if (q === '') return null;
	const c = code.toLowerCase();
	const digits = q.replace('.', '');
	if (c === digits) return 0;
	if (c.startsWith(digits)) return 1;
	const words = q.split(/\s+/);
	const main = mainPart(en.toLowerCase());
	if (main.includes(q)) return 2;
	if (words.every((w) => main.includes(w))) return 3;
	const text = `${en} ${nl}`.toLowerCase();
	return words.every((w) => text.includes(w)) ? 4 : null;
}

/** Find SBI 2025 codes by code prefix or by words in the English or Dutch title, best match first. */
export function searchSbi(data: Crosswalk, query: string): Hit[] {
	return Object.entries(data.sbi25)
		.flatMap(([code, entry]) => {
			const rank = matchRank(code, entry.en, entry.nl, query);
			return rank === null ? [] : [{ code, title: entry.en, level: entry.level, rank }];
		})
		.sort((a, b) => a.rank - b.rank || a.code.localeCompare(b.code))
		.slice(0, MAX_RESULTS)
		.map(({ code, title, level }) => ({ code, title, level }));
}

const nace2Item = (data: Crosswalk, code: string): Item => ({ code, title: data.nace2Titles[code] ?? '' });

/**
 * Find NACE Rev. 2 (= SBI 2008) classes by code (with or without the dot, "64.19") or by words of their Dutch title,
 * best match first, each with the SBI 2025 classes it corresponds to: the way in for a reader who knows NACE Rev. 2.
 */
export function searchNace2(data: Crosswalk, query: string): NaceHit[] {
	const sbi25By = new Map<string, readonly string[]>();
	for (const [sbi, naces] of Object.entries(data.sbi25ToNace2))
		for (const n of naces) sbi25By.set(n, [...(sbi25By.get(n) ?? []), sbi]);
	return [...sbi25By.keys()]
		.flatMap((code) => {
			const title = data.nace2Titles[code] ?? '';
			const rank = matchRank(code, title, title, query);
			return rank === null ? [] : [{ code, title, rank }];
		})
		.sort((a, b) => a.rank - b.rank || a.code.localeCompare(b.code))
		.slice(0, MAX_RESULTS)
		.map(({ code, title }) => ({
			code,
			title,
			sbi25: sortByCode((sbi25By.get(code) ?? []).map((c) => ({ code: c, title: data.sbi25[c]?.en ?? '' })))
		}));
}

/** "6419" as NACE writes it, "64.19"; a section letter or a two-digit division stays as it is. */
export const naceCode = (code: string): string =>
	/^\d{3,4}$/.test(code) ? `${code.slice(0, 2)}.${code.slice(2)}` : code;

/**
 * The classification standards and the hops between them, for the diagram on /classification: in chain order, with
 * who uses each, the standards that share its codes (`same`) and how the next one is reached (`hop`).
 */
export const CHAIN = [
	{ id: 'sbi25', name: 'SBI 2025', where: 'Netherlands (CBS)', same: [], hop: 'Same first four digits' },
	{
		id: 'nace21',
		name: 'NACE Rev. 2.1',
		where: 'European Union, from 2025',
		same: [],
		hop: 'CBS conversion table SBI 2025 to SBI 2008'
	},
	{
		id: 'nace2',
		name: 'NACE Rev. 2',
		where: 'European Union, 2008 to 2024',
		same: ['SBI 2008'],
		hop: 'The same class, or the ISIC class it subdivides'
	},
	{ id: 'isic4', name: 'ISIC Rev. 4', where: 'United Nations', same: [], hop: 'UN correspondence table' },
	{ id: 'isic31', name: 'ISIC Rev. 3.1', where: 'United Nations', same: [], hop: 'UN correspondence table' },
	{ id: 'naics', name: 'NAICS 2002', where: 'United States', same: [], hop: 'US Census concordance' },
	{
		id: 'sic',
		name: 'SIC 1987',
		where: 'United States',
		same: [],
		hop: 'NYU Stern company list: each company has a SIC code and an industry'
	},
	{ id: 'damodaran', name: 'Damodaran industry', where: 'NYU Stern (Damodaran) data', same: [], hop: null }
] as const satisfies readonly {
	readonly id: string;
	readonly name: string;
	readonly where: string;
	readonly same: readonly string[];
	readonly hop: string | null;
}[];

/** Four-digit SBI 2025 classes at or under `code` (a section letter or a 2-4 digit code). */
function classesUnder(data: Crosswalk, code: string): string[] {
	return Object.keys(data.sbi25).filter(
		(c) => c.length === 4 && (data.sbi25[code]?.level === 1 ? data.sbi25[c]?.section === code : c.startsWith(code))
	);
}

export function trace(data: Crosswalk, code: string): Trace | null {
	const entry = data.sbi25[code];
	if (!entry) return null;
	return traceClasses(data, { code, title: entry.en }, classesUnder(data, code));
}

/**
 * The forward chain from a set of four-digit SBI 2025 classes (unknown ones are skipped), as one trace: the classes
 * of a code on /classification, or the activities a case includes (#203). `start` names the set in the heading.
 */
export function traceClasses(data: Crosswalk, start: Item, wanted: readonly string[]): Trace {
	const classes = uniq(wanted.filter((c) => c.length === 4 && data.sbi25[c]?.level === 4));
	const nace2 = uniq(classes.flatMap((c) => data.sbi25ToNace2[c] ?? []));
	const isic4 = uniq(nace2.flatMap((c) => (data.nace2ToIsic4[c] ? [data.nace2ToIsic4[c]] : [])));
	const isic31 = uniq(isic4.flatMap((c) => data.isic4ToIsic31[c] ?? []));
	const naics = uniq(isic31.flatMap((c) => data.isic31ToNaics[c] ?? []));
	const sic = uniq(naics.flatMap((c) => data.naicsToSic[c] ?? []));

	const counts = new Map<string, number>();
	const add = (industry: string, n: number) => counts.set(industry, (counts.get(industry) ?? 0) + n);
	for (const s of sic) for (const [industry, n] of data.damodaran[s] ?? []) add(industry, n);
	// a group code such as 6020 counts for the real codes it stands for, split evenly
	for (const [alias, children] of Object.entries(data.sicAlias)) {
		const hit = children.filter((c) => sic.includes(c));
		if (hit.length > 0)
			for (const [industry, n] of data.damodaran[alias] ?? []) add(industry, (n * hit.length) / children.length);
	}
	const total = [...counts.values()].reduce((a, b) => a + b, 0);
	const damodaran = [...counts]
		.map(([industry, companies]) => ({ industry, companies, share: total === 0 ? 0 : companies / total }))
		.sort((a, b) => b.companies - a.companies || a.industry.localeCompare(b.industry));

	return {
		start,
		nace21: sortByCode(classes.map((c) => ({ code: c, title: get(data.sbi25, c).en }))),
		nace2: sortByCode(nace2.map((c) => nace2Item(data, c))),
		nace: sortByCode(classes.map((c) => ({ code: c, title: get(data.sbi25, c).en }))).map((n21) => ({
			nace21: n21,
			nace2: sortByCode((data.sbi25ToNace2[n21.code] ?? []).map((c) => nace2Item(data, c)))
		})),
		isic4: sortByCode(isic4.map((c) => ({ code: c, title: '' }))),
		isic31: sortByCode(isic31.map((c) => ({ code: c, title: data.isic31Titles[c] ?? '' }))),
		naics: sortByCode(naics.map((c) => ({ code: c, title: data.naicsTitles[c] ?? '' }))),
		sic: sortByCode(sic.map((c) => ({ code: c, title: data.sicTitles[c] ?? '' }))),
		damodaran
	};
}

export interface Ranked extends Item {
	/** Share of the weight that reached an SBI class, splitting evenly at every one-to-many hop. Adds up to 1. */
	readonly share: number;
}

export interface ReverseTrace {
	readonly industry: string;
	readonly companies: number;
	/** Fraction of the industry's companies whose SIC code could be followed all the way to an SBI 2025 class. */
	readonly followed: number;
	readonly sic: readonly (Item & { readonly companies: number })[];
	/** SBI 2025 classes (4 digits), best match first. */
	readonly sbi25: readonly Ranked[];
}

export const MAX_REVERSE = 25;

type Inverse = Record<string, string[]>;
interface Inverses {
	readonly sicToNaics: Inverse;
	readonly naicsToIsic31: Inverse;
	readonly isic31ToIsic4: Inverse;
	readonly isic4ToNace2: Inverse;
	readonly nace2ToSbi25: Inverse;
}

const inverseCache = new WeakMap<Crosswalk, Inverses>();

function invert(map: Readonly<Record<string, readonly string[]>>): Record<string, string[]> {
	const out: Record<string, string[]> = {};
	for (const [from, tos] of Object.entries(map)) for (const to of tos) (out[to] ??= []).push(from);
	return out;
}

function inverses(data: Crosswalk): Inverses {
	let inv = inverseCache.get(data);
	if (!inv) {
		inv = {
			sicToNaics: invert(data.naicsToSic),
			naicsToIsic31: invert(data.isic31ToNaics),
			isic31ToIsic4: invert(data.isic4ToIsic31),
			isic4ToNace2: invert(Object.fromEntries(Object.entries(data.nace2ToIsic4).map(([n, i]) => [n, [i]]))),
			nace2ToSbi25: invert(data.sbi25ToNace2)
		};
		inverseCache.set(data, inv);
	}
	return inv;
}

/** Move weight one hop, splitting each node's weight evenly over its targets. Nodes with no target drop out. */
function hop(weights: Map<string, number>, next: Readonly<Inverse>): Map<string, number> {
	const out = new Map<string, number>();
	for (const [node, w] of weights) {
		const targets = next[node] ?? [];
		for (const t of targets) out.set(t, (out.get(t) ?? 0) + w / targets.length);
	}
	return out;
}

export function industries(data: Crosswalk): string[] {
	const names = new Set<string>();
	for (const list of Object.values(data.damodaran)) for (const [name] of list) names.add(name);
	return [...names].sort((a, b) => a.localeCompare(b));
}

/** From a Damodaran industry back to SBI 2025 classes, weighting by where its companies sit. */
export function reverseTrace(data: Crosswalk, industry: string): ReverseTrace | null {
	const sicCounts = new Map<string, number>();
	for (const [sic, list] of Object.entries(data.damodaran)) {
		for (const [name, n] of list) if (name === industry) sicCounts.set(sic, n);
	}
	const companies = [...sicCounts.values()].reduce((a, b) => a + b, 0);
	if (companies === 0) return null;

	const inv = inverses(data);
	let weights = new Map<string, number>();
	for (const [sic, n] of sicCounts) {
		const real = data.sicAlias[sic] ?? [sic];
		for (const r of real) weights.set(r, (weights.get(r) ?? 0) + n / companies / real.length);
	}
	weights = hop(weights, inv.sicToNaics);
	weights = hop(weights, inv.naicsToIsic31);
	weights = hop(weights, inv.isic31ToIsic4);
	weights = hop(weights, inv.isic4ToNace2);
	weights = hop(weights, inv.nace2ToSbi25);

	const reached = [...weights].flatMap(([code, w]) => {
		const entry = data.sbi25[code];
		return entry ? [{ code, title: entry.en, w }] : [];
	});
	const followed = reached.reduce((sum, { w }) => sum + w, 0);
	const sbi25 = reached
		.map(({ code, title, w }) => ({ code, title, share: w / followed }))
		.sort((a, b) => b.share - a.share || a.code.localeCompare(b.code));

	return {
		industry,
		companies,
		followed,
		sic: [...sicCounts]
			.map(([code, n]) => ({
				code,
				title: data.sicTitles[code] ?? (data.sicAlias[code] ? `group code for ${data.sicAlias[code].join(', ')}` : ''),
				companies: n
			}))
			.sort((a, b) => b.companies - a.companies || a.code.localeCompare(b.code)),
		sbi25
	};
}

/** A share between 0 and 1 as a percentage with one decimal, such as "12.5%"; a share that would round to 0.0% is "<0.1%". */
export const formatShare = (share: number): string =>
	share > 0 && share < 0.0005 ? '<0.1%' : `${(share * 100).toFixed(1)}%`;

/**
 * A company count. Counts can be fractional where a group SIC code is split over its real codes, so a count under 10
 * that is not whole keeps one decimal ("0.5") rather than rounding to a misleading 0 or 1.
 */
export const formatCompanies = (n: number): string =>
	Number.isInteger(n) || n >= 10 ? Math.round(n).toLocaleString('en') : n.toFixed(1);

/** How the Damodaran industries split: `top` is shown at once, `rest` (also every match under `minShare`) behind "Show all". */
export function splitMatches(
	matches: readonly Match[],
	top = 8,
	minShare = 0.001
): { readonly top: readonly Match[]; readonly rest: readonly Match[] } {
	const shown = matches.filter((m, i) => i < top && m.share >= minShare);
	return { top: shown, rest: matches.slice(shown.length) };
}

export interface Confidence {
	readonly level: 'clear' | 'mixed' | 'weak';
	readonly label: string;
	readonly share: number;
}

/** A guide to how clearly the code points to one industry, from the share of the best match. Null when nothing matched. */
export function confidence(matches: readonly Match[]): Confidence | null {
	const best = matches[0];
	if (!best) return null;
	if (best.share >= 0.6) return { level: 'clear', label: 'clear match', share: best.share };
	if (best.share >= 0.35) return { level: 'mixed', label: 'mixed match', share: best.share };
	return { level: 'weak', label: 'weak match', share: best.share };
}

export type StepKey = 'nace21' | 'nace2' | 'isic4' | 'isic31' | 'naics' | 'sic';

/** The hops of the forward chain, in order, with their short label for the one-line summary. */
export const STEPS: readonly { readonly key: StepKey; readonly short: string }[] = [
	{ key: 'nace21', short: 'NACE 2.1' },
	{ key: 'nace2', short: 'SBI 2008' },
	{ key: 'isic4', short: 'ISIC 4' },
	{ key: 'isic31', short: 'ISIC 3.1' },
	{ key: 'naics', short: 'NAICS' },
	{ key: 'sic', short: 'SIC' }
];

/** The chain as one line of steps with the number of codes reached at each, to show how far it fans out. */
export const chainSummary = (
	t: Trace
): readonly { readonly key: StepKey; readonly label: string; readonly count: number }[] =>
	STEPS.map(({ key, short }) => ({ key, label: short, count: t[key].length }));
