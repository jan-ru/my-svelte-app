// src/lib/valuation/case-view.ts
// What case mode (#203) shows and writes for a case: which SBI version each code on the extract is, the SBI 2025
// classes it stands for, the Damodaran sectors those classes lead to (the same chain as /classification), whether
// the chosen sector needs a reason, and the case file for the valuation file. Pure: the crosswalk data is passed in.
import {
	STEPS,
	confidence,
	formatShare,
	traceClasses,
	type Confidence,
	type Crosswalk,
	type Item,
	type Match,
	type StepKey
} from '../crosswalk';
import type { KvkActivity, KvkExtract } from './kvk';
import type { ValuationNav } from './nav';

/** Which SBI an extract's code is: KvK moved from SBI 2008 to SBI 2025, and both use four- or five-digit codes. */
export type SbiVersion = '2025' | '2008' | 'unknown';

export interface ActivityView {
	readonly activity: KvkActivity;
	/** The four-digit class the code belongs to (a five-digit code is a Dutch subclass of it). */
	readonly class4: string;
	readonly version: SbiVersion;
	/** The SBI 2025 classes the code stands for: itself in SBI 2025, or what SBI 2008 converts to. */
	readonly candidates: readonly Item[];
}

export interface CaseView {
	readonly activities: readonly ActivityView[];
	/** The SBI 2025 classes the case includes. */
	readonly included: readonly Item[];
	/** Codes asked for that are not SBI 2025 classes. */
	readonly unknown: readonly string[];
	/** Damodaran industries reached from the included classes, most companies first. */
	readonly matches: readonly Match[];
	/** The industry with the largest share, which the case starts from. */
	readonly suggested: string | null;
	readonly fit: Confidence | null;
	/** How far the chain fans out at each step, for the case file. */
	readonly chain: readonly { readonly key: StepKey; readonly label: string; readonly count: number }[];
	/** A sector other than the suggested one is chosen, so the analyst gives a reason. */
	readonly needsReason: boolean;
	readonly reasonMissing: boolean;
}

const words = (text: string): readonly string[] => text.toLowerCase().match(/\p{L}{4,}/gu) ?? [];

/** The share of the description's words found in a title, from 0 to 1. */
function overlap(description: string, title: string | undefined): number {
	const mine = words(description);
	if (mine.length === 0 || !title) return 0;
	const theirs = new Set(words(title));
	return mine.filter((w) => theirs.has(w)).length / mine.length;
}

/** SBI 2008 classes, each with the SBI 2025 classes that convert to it. */
function sbi2008To2025(data: Crosswalk): ReadonlyMap<string, readonly string[]> {
	const map = new Map<string, string[]>();
	for (const [sbi25, codes] of Object.entries(data.sbi25ToNace2))
		for (const c of codes) map.set(c, [...(map.get(c) ?? []), sbi25]);
	return map;
}

/**
 * The version of an extract's code. A class that exists in only one version is that version; one in both is decided
 * by which title the extract's description resembles more, and stays unknown on a tie.
 */
export function sbiVersion(data: Crosswalk, activity: KvkActivity): SbiVersion {
	const class4 = activity.code.slice(0, 4);
	const in2025 = data.sbi25[class4]?.level === 4;
	const in2008 = data.nace2Titles[class4] !== undefined || sbi2008To2025(data).has(class4);
	if (in2025 !== in2008) return in2025 ? '2025' : '2008';
	if (!in2025) return 'unknown';
	const as2025 = Math.max(
		overlap(activity.title, data.sbi25[class4]?.nl),
		overlap(activity.title, data.sbi25[class4]?.en)
	);
	const as2008 = overlap(activity.title, data.nace2Titles[class4]);
	return as2025 === as2008 ? 'unknown' : as2025 > as2008 ? '2025' : '2008';
}

const item = (data: Crosswalk, code: string): Item => ({ code, title: data.sbi25[code]?.en ?? '' });

/** The SBI 2025 classes an extract's code stands for, in code order. */
export function candidatesOf(data: Crosswalk, activity: KvkActivity, version: SbiVersion): readonly Item[] {
	const class4 = activity.code.slice(0, 4);
	const own = data.sbi25[class4]?.level === 4 ? [class4] : [];
	const converted = sbi2008To2025(data).get(class4) ?? [];
	const codes = version === '2025' ? own : version === '2008' ? converted : [...own, ...converted];
	return [...new Set(codes)].sort().map((c) => item(data, c));
}

export function activityViews(data: Crosswalk, extract: KvkExtract): readonly ActivityView[] {
	return extract.activities.map((activity) => {
		const version = sbiVersion(data, activity);
		return { activity, class4: activity.code.slice(0, 4), version, candidates: candidatesOf(data, activity, version) };
	});
}

/** The classes a new case includes: those of its main activity. */
export const defaultSbi = (data: Crosswalk, extract: KvkExtract): readonly string[] =>
	(activityViews(data, extract)[0]?.candidates ?? []).map((c) => c.code);

export interface CaseChoice {
	/** The included classes; null for the default (the main activity's). */
	readonly sbi: readonly string[] | null;
	readonly industry: string | null;
	readonly why: string;
}

export function caseView(data: Crosswalk, extract: KvkExtract, choice: CaseChoice): CaseView {
	const activities = activityViews(data, extract);
	const asked = choice.sbi ?? (activities[0]?.candidates ?? []).map((c) => c.code);
	const known = asked.filter((c) => data.sbi25[c]?.level === 4);
	const trace = traceClasses(data, { code: extract.kvk, title: extract.name }, known);
	const suggested = trace.damodaran[0]?.industry ?? null;
	const needsReason = suggested !== null && choice.industry !== null && choice.industry !== suggested;
	return {
		activities,
		included: known.map((c) => item(data, c)),
		unknown: asked.filter((c) => !known.includes(c)),
		matches: trace.damodaran,
		suggested,
		fit: confidence(trace.damodaran),
		chain: STEPS.map(({ key, short }) => ({ key, label: short, count: trace[key].length })),
		needsReason,
		reasonMissing: needsReason && choice.why === ''
	};
}

/**
 * A new case from an uploaded extract (#203): the main activity's classes, the sector they suggest and Damodaran's
 * European figures (a KvK extract is a Dutch business). The rest of `nav` is kept; a ticker is dropped.
 */
export function startCase(data: Crosswalk, extract: KvkExtract, nav: ValuationNav): ValuationNav {
	const suggested = caseView(data, extract, { sbi: null, industry: null, why: '' }).suggested;
	return {
		...nav,
		symbol: '',
		region: 'europe',
		case: extract,
		sbi: defaultSbi(data, extract),
		why: '',
		industry: suggested
	};
}

/** A Markdown table cell: one line, backslashes and pipes escaped, no leading heading or list marker. */
const cell = (text: string): string =>
	text
		.replace(/\s+/g, ' ')
		.replace(/[\\|]/g, (c) => `\\${c}`)
		.replace(/^[#>*-]+\s*/, '')
		.trim();

const VERSION_LABEL: Readonly<Record<SbiVersion, string>> = {
	'2025': 'SBI 2025',
	'2008': 'SBI 2008',
	unknown: 'SBI 2008 or 2025'
};

export interface CaseFileInput {
	readonly extract: KvkExtract;
	readonly view: CaseView;
	readonly industry: string | null;
	readonly why: string;
	readonly region: string;
	readonly countrySet: string;
	/** The date the file is written, YYYY-MM-DD. */
	readonly date: string;
	/** The date the classification tables were built. */
	readonly generated: string;
}

/** The section on the activities and the classes they map to. */
function classificationLines(view: CaseView): string[] {
	return [
		'## Activities on the extract',
		'',
		'| SBI code | Description | Main | Read as | SBI 2025 classes |',
		'|---|---|---|---|---|',
		...view.activities.map(
			(a) =>
				`| ${a.activity.code} | ${cell(a.activity.title)} | ${a.activity.main ? 'yes' : ''} | ${VERSION_LABEL[a.version]} | ${a.candidates.map((c) => c.code).join(', ')} |`
		),
		'',
		'## Included SBI 2025 classes',
		'',
		...(view.included.length > 0 ? view.included.map((c) => `- ${c.code} ${cell(c.title)}`) : ['- none']),
		'',
		'## Mapping chain',
		'',
		`SBI 2025 (${String(view.included.length)}) → ${view.chain.map((s) => `${s.label} (${String(s.count)})`).join(' → ')} → Damodaran (${String(view.matches.length)})`,
		''
	];
}

/** The section on the sectors the chain reaches and the one chosen. */
function sectorLines(input: CaseFileInput): string[] {
	const { view, industry, why } = input;
	const reason =
		industry === null || !view.needsReason
			? '(none needed: the suggested sector)'
			: why === ''
				? '(none given)'
				: cell(why);
	return [
		'## Damodaran sectors from the classification',
		'',
		'| Sector | Companies | Share |',
		'|---|---|---|',
		...view.matches
			.slice(0, 10)
			.map((m) => `| ${cell(m.industry)} | ${m.companies.toFixed(1)} | ${formatShare(m.share)} |`),
		'',
		view.fit ? `Fit: ${view.fit.label}, best match ${formatShare(view.fit.share)}.` : 'No sector was reached.',
		'',
		'## Choices',
		'',
		`- Sector: ${industry === null ? '(none chosen)' : cell(industry)}${view.suggested ? ` (suggested: ${cell(view.suggested)})` : ''}`,
		`- Reason for another sector: ${reason}`,
		`- Damodaran region: ${cell(input.region)}`,
		`- Country set: ${cell(input.countrySet)}`,
		''
	];
}

/** The case as a Markdown file for the valuation file: what was read, how it was mapped and what was chosen. */
export function caseFileText(input: CaseFileInput): string {
	return [
		`# Case: ${cell(input.extract.name)}`,
		'',
		`- KvK number: ${input.extract.kvk}`,
		`- Written: ${input.date}, valuation page, case mode`,
		'',
		...classificationLines(input.view),
		...sectorLines(input),
		`Classification tables (CBS, UN, US Census, NYU Stern) built on ${input.generated}. Only the company name, KvK number and activities were read from the extract; the extract itself was not kept.`,
		''
	].join('\n');
}
