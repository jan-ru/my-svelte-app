import { describe, expect, it } from 'vitest';
import type { Crosswalk } from '../crosswalk';
import { activityViews, caseFileText, caseView, defaultSbi, sbiVersion, startCase } from './case-view';
import { parseValuationNav } from './nav';
import type { KvkExtract } from './kvk';

// SBI 2025 split SBI 2008's 6201 (software) into 6210 and 6220; 4711 (supermarkets) exists in both with the same code.
const data: Crosswalk = {
	generated: '2026-10-25',
	companies: 30,
	sbi25: {
		'6210': { level: 4, section: 'K', nl: 'Computerprogrammering', en: 'Computer programming activities' },
		'6220': { level: 4, section: 'K', nl: 'Advisering op het gebied van IT', en: 'Computer consultancy' },
		'4711': { level: 4, section: 'G', nl: 'Supermarkten en dergelijke', en: 'Supermarkets' }
	},
	sbi25ToNace2: { '6210': ['6201'], '6220': ['6201', '6202'], '4711': ['4711'] },
	nace2Titles: {
		'6201': 'Ontwikkelen, produceren en uitgeven van software',
		'6202': 'Advisering op het gebied van informatietechnologie',
		'4711': 'Supermarkten en warenhuizen'
	},
	nace2ToIsic4: { '6201': '6201', '6202': '6202', '4711': '4711' },
	isic4ToIsic31: { '6201': ['7221'], '6202': ['7210'], '4711': ['5211'] },
	isic31Titles: {},
	isic31ToNaics: { '7221': ['511210'], '7210': ['541512'], '5211': ['445110'] },
	naicsTitles: {},
	naicsToSic: { '511210': ['7372'], '541512': ['7373'], '445110': ['5411'] },
	sicTitles: {},
	sicAlias: {},
	damodaran: {
		'7372': [
			['Software (System & Application)', 8],
			['Software (Internet)', 2]
		],
		'7373': [['Information Services', 5]],
		'5411': [['Retail (Grocery and Food)', 6]]
	}
};

const extract: KvkExtract = {
	name: 'Voorbeeld | Software',
	kvk: '12345678',
	activities: [
		{ code: '62010', title: 'Ontwikkelen, produceren en uitgeven van software', main: true },
		{ code: '4711', title: 'Supermarkten', main: false }
	]
};

describe('sbiVersion and the candidate classes', () => {
	it('reads a code that exists only in SBI 2008 as 2008, and converts it to its SBI 2025 classes', () => {
		const [software] = activityViews(data, extract);
		expect(software?.version).toBe('2008');
		expect(software?.class4).toBe('6201');
		expect(software?.candidates.map((c) => c.code)).toEqual(['6210', '6220']);
	});
	it('decides a code that exists in both by which title the description resembles', () => {
		expect(sbiVersion(data, { code: '4711', title: 'Supermarkten en warenhuizen', main: true })).toBe('2008');
		expect(sbiVersion(data, { code: '4711', title: 'Supermarkten en dergelijke', main: true })).toBe('2025');
	});
	it('leaves it unknown on a tie, and offers the classes of both readings', () => {
		const tie = { code: '4711', title: 'Supermarkten', main: true };
		expect(sbiVersion(data, tie)).toBe('unknown');
		expect(sbiVersion(data, { code: '9999', title: 'x', main: true })).toBe('unknown');
		const [view] = activityViews(data, { ...extract, activities: [tie] });
		expect(view?.candidates.map((c) => c.code)).toEqual(['4711']);
	});
	it('includes the main activity’s classes in a new case', () => {
		expect(defaultSbi(data, extract)).toEqual(['6210', '6220']);
	});
});

describe('caseView', () => {
	it('follows the included classes to Damodaran sectors and suggests the largest', () => {
		const view = caseView(data, extract, { sbi: null, industry: null, why: '' });
		expect(view.included.map((c) => c.code)).toEqual(['6210', '6220']);
		expect(view.matches.map((m) => m.industry)).toEqual([
			'Software (System & Application)',
			'Information Services',
			'Software (Internet)'
		]);
		expect(view.suggested).toBe('Software (System & Application)');
		expect(view.needsReason).toBe(false);
	});
	it('asks for a reason when another sector is chosen, and says when it is missing', () => {
		const other = caseView(data, extract, { sbi: null, industry: 'Information Services', why: '' });
		expect([other.needsReason, other.reasonMissing]).toEqual([true, true]);
		const given = caseView(data, extract, { sbi: null, industry: 'Information Services', why: 'Consulting firm' });
		expect([given.needsReason, given.reasonMissing]).toEqual([true, false]);
	});
	it('takes the included classes as chosen, and lists codes that are not SBI 2025 classes', () => {
		const view = caseView(data, extract, { sbi: ['4711', '1234'], industry: null, why: '' });
		expect(view.included.map((c) => c.code)).toEqual(['4711']);
		expect(view.unknown).toEqual(['1234']);
		expect(view.suggested).toBe('Retail (Grocery and Food)');
		const none = caseView(data, extract, { sbi: [], industry: null, why: '' });
		expect([none.included, none.matches, none.suggested]).toEqual([[], [], null]);
	});
});

describe('caseFileText', () => {
	const file = (industry: string | null, why: string) =>
		caseFileText({
			extract,
			view: caseView(data, extract, { sbi: null, industry, why }),
			industry,
			why,
			region: 'Europe',
			countrySet: 'Netherlands',
			date: '2026-12-04',
			generated: data.generated
		});
	it('records what was read, how it was mapped and what was chosen', () => {
		const text = file('Information Services', 'Consulting | firm');
		expect(text).toContain('# Case: Voorbeeld \\| Software');
		expect(text).toContain('- KvK number: 12345678');
		expect(text).toContain(
			'| 62010 | Ontwikkelen, produceren en uitgeven van software | yes | SBI 2008 | 6210, 6220 |'
		);
		expect(text).toContain('- 6210 Computer programming activities');
		expect(text).toMatch(/SBI 2025 \(2\) → NACE 2\.1 \(2\) → .* → Damodaran \(3\)/);
		expect(text).toContain('- Sector: Information Services (suggested: Software (System & Application))');
		expect(text).toContain('- Reason for another sector: Consulting \\| firm');
		expect(text).toContain('- Country set: Netherlands');
		expect(text).toContain('the extract itself was not kept');
	});
	it('escapes a backslash before a pipe, so the pipe stays escaped', () => {
		expect(file('Information Services', 'a\\|b')).toContain('- Reason for another sector: a\\\\\\|b');
	});
	it('says when no reason is needed or none was given', () => {
		expect(file('Software (System & Application)', '')).toContain('(none needed: the suggested sector)');
		expect(file('Information Services', '')).toContain('Reason for another sector: (none given)');
	});
});

describe('startCase', () => {
	const started: KvkExtract = {
		name: 'Voorbeeld Software B.V.',
		kvk: '12345678',
		activities: [{ code: '62010', title: 'Ontwikkelen, produceren en uitgeven van software', main: true }]
	};

	it('starts from the main activity, its suggested sector and Europe, and drops the ticker', () => {
		const base = { ...parseValuationNav(new URLSearchParams('symbol=AAPL&peer=MSFT')), why: 'old' };
		const nav = startCase(data, started, base);
		expect(nav).toMatchObject({
			symbol: '',
			region: 'europe',
			case: started,
			sbi: defaultSbi(data, started),
			why: '',
			industry: caseView(data, started, { sbi: null, industry: null, why: '' }).suggested,
			peers: ['MSFT']
		});
	});
});
