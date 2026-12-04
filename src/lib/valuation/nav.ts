// src/lib/valuation/nav.ts
// The valuation page keeps all of its state in the URL, so a bookmark keeps the company, the picked peers and
// the benchmark. This module reads and writes that state; it is pure.
import { MAX_SELECTION, MULTIPLES, REGIONS } from '../catalog';
import { parseSource, type Source } from '../source';
import { parseSymbol } from '../symbol';
import { decodeCase, encodeCase, readReason, readSbi } from './case';
import { decodeCompany, encodeCompany } from './company';
import { normaliseCountries, normaliseSetName } from './country-set';
import type { Band, CompanyFigures } from './data';
import type { KvkExtract } from './kvk';

export const VALUATION_PATH = '/financials/valuation';

/** Each peer costs a few API calls, so the list is capped. */
export const MAX_PEERS = 8;

export const DEFAULT_MULTIPLES: readonly string[] = ['ev_ebitda', 'ev_sales', 'pe_trailing'];
export const DEFAULT_REGION = 'global';

export interface ValuationNav {
	/** Upper-cased ticker, or '' when none (or an invalid one) was given. Ignored when `company` is set. */
	readonly symbol: string;
	/** A private company's figures from an uploaded template, carried in the URL as `co`. */
	readonly company: CompanyFigures | null;
	readonly peers: readonly string[];
	/** Multiple ids from `MULTIPLES`, in catalog order. */
	readonly multiples: readonly string[];
	/** The Damodaran region: the sector row's figures, and the country set unless custom countries are picked. */
	readonly region: string;
	/** A custom country set (`cs`, company-list names, alphabetical); empty means the region is the set. */
	readonly countries: readonly string[];
	/** The custom set's name (`csname`), such as "Branch countries"; '' when none. */
	readonly setName: string;
	/** A Damodaran industry name, or null for no sector benchmark. */
	readonly industry: string | null;
	/** Manual bands by multiple id (`lo.<id>` and `hi.<id>` in the query), only for selected multiples. */
	readonly overrides: Readonly<Record<string, Band>>;
	readonly source?: Source;
	/** Case mode (#203): what was read from a KvK extract (case), or null outside a case. */
	readonly case: KvkExtract | null;
	/** The SBI 2025 classes the case includes (sbi); null for the default, the main activity's. */
	readonly sbi: readonly string[] | null;
	/** Why the case uses a sector other than the suggested one (why); '' when none is given. */
	readonly why: string;
}

const MAX_NAME_LENGTH = 100;

function readPeers(sp: URLSearchParams, symbol: string): string[] {
	// a peer field may hold several tickers typed with commas or spaces
	const typed = sp.getAll('peer').flatMap((v) => v.split(/[\s,]+/));
	const valid = typed.map(parseSymbol).filter((s): s is string => s !== null && s !== symbol);
	return [...new Set(valid)].slice(0, MAX_PEERS);
}

function readMultiples(sp: URLSearchParams): string[] {
	if (!sp.has('m')) return [...DEFAULT_MULTIPLES];
	const asked = new Set(sp.getAll('m'));
	return MULTIPLES.map((m) => m.id)
		.filter((id) => asked.has(id))
		.slice(0, MAX_SELECTION);
}

const positive = (raw: string | null): number | null => {
	const value = Number((raw ?? '').trim().replace(',', '.'));
	return raw !== null && raw.trim() !== '' && Number.isFinite(value) && value > 0 ? value : null;
};

/** A manual band needs both ends; the order does not matter here (`valueMethod` sorts them). */
function readOverrides(sp: URLSearchParams, multiples: readonly string[]): Record<string, Band> {
	return Object.fromEntries(
		multiples.flatMap((id) => {
			const low = positive(sp.get(`lo.${id}`));
			const high = positive(sp.get(`hi.${id}`));
			return low !== null && high !== null ? [[id, { low, high }]] : [];
		})
	);
}

/** The case fields; sbi and why only count inside a case. */
function readCase(sp: URLSearchParams): Pick<ValuationNav, 'case' | 'sbi' | 'why'> {
	const extract = decodeCase(sp.get('case'));
	if (!extract) return { case: null, sbi: null, why: '' };
	return { case: extract, sbi: sp.has('sbi') ? readSbi(sp.getAll('sbi')) : null, why: readReason(sp.get('why')) };
}

/**
 * Parse the query. `industries` is the known Damodaran list and `countries` the company list's countries; a name
 * outside them is dropped.
 */
export function parseValuationNav(
	sp: URLSearchParams,
	industries: readonly string[] = [],
	countries: readonly string[] = []
): ValuationNav {
	const symbol = parseSymbol(sp.get('symbol')) ?? '';
	const region = sp.get('region') ?? '';
	const industry = sp.get('industry') ?? '';
	const source = parseSource(sp.get('source'));
	const multiples = readMultiples(sp);
	const set = normaliseCountries(sp.getAll('cs'), countries);
	return {
		symbol,
		company: decodeCompany(sp.get('co')),
		peers: readPeers(sp, symbol),
		multiples,
		region: REGIONS.some((r) => r.id === region) ? region : DEFAULT_REGION,
		countries: set,
		setName: set.length > 0 ? normaliseSetName(sp.get('csname')) : '',
		industry: industry.length <= MAX_NAME_LENGTH && industries.includes(industry) ? industry : null,
		overrides: readOverrides(sp, multiples),
		...(source ? { source } : {}),
		...readCase(sp)
	};
}

/** The URL for a state; the inverse of `parseValuationNav`. */
export function valuationHref(nav: ValuationNav): string {
	const sp = new URLSearchParams();
	if (nav.company) sp.set('co', encodeCompany(nav.company));
	else if (nav.symbol) sp.set('symbol', nav.symbol);
	for (const p of nav.peers) sp.append('peer', p);
	if (nav.multiples.length === 0) sp.append('m', '');
	for (const m of nav.multiples) sp.append('m', m);
	sp.set('region', nav.region);
	for (const c of nav.countries) sp.append('cs', c);
	if (nav.countries.length > 0 && nav.setName) sp.set('csname', nav.setName);
	if (nav.industry) sp.set('industry', nav.industry);
	for (const [id, band] of Object.entries(nav.overrides)) {
		sp.set(`lo.${id}`, String(band.low));
		sp.set(`hi.${id}`, String(band.high));
	}
	if (nav.source) sp.set('source', nav.source);
	if (nav.case) {
		sp.set('case', encodeCase(nav.case));
		// an empty marker keeps "none included" apart from "the default"
		if (nav.sbi !== null) for (const c of ['', ...nav.sbi]) sp.append('sbi', c);
		if (nav.why) sp.set('why', nav.why);
	}
	return `${VALUATION_PATH}?${sp}`;
}

/** The form action of the template upload: it keeps the rest of the page state and replaces the company. */
export const uploadAction = (nav: ValuationNav): string =>
	`?/upload&${valuationHref({ ...nav, company: null, symbol: '' }).split('?')[1] ?? ''}`;

/** The form action of the KvK upload: it keeps the rest of the page state and starts a new case. */
export const kvkAction = (nav: ValuationNav): string =>
	`?/kvk&${valuationHref({ ...nav, case: null, sbi: null, why: '', industry: null }).split('?')[1] ?? ''}`;

/** The case file of the current case (#203), with the same query as the page. */
export const caseFileHref = (nav: ValuationNav): string =>
	`${VALUATION_PATH}/case?${valuationHref(nav).split('?')[1] ?? ''}`;

/** The valuation page for one ticker (and the source asked for), with everything else at its default. */
export function valuationLink(symbol: string, source?: Source): string {
	const sp = new URLSearchParams();
	if (symbol) sp.set('symbol', symbol);
	if (source) sp.set('source', source);
	const query = sp.toString();
	return query ? `${VALUATION_PATH}?${query}` : VALUATION_PATH;
}
