import { describe, expect, it } from 'vitest';
import {
	CHAIN,
	chainSummary,
	confidence,
	formatCompanies,
	formatShare,
	matchRank,
	naceCode,
	searchNace2,
	searchSbi,
	splitMatches,
	trace,
	type Crosswalk,
	type Match
} from './crosswalk';

const data: Crosswalk = {
	generated: '2026-10-25',
	companies: 10,
	sbi25: {
		C: { level: 1, section: 'C', nl: 'INDUSTRIE', en: 'MANUFACTURING' },
		'10': { level: 2, section: 'C', nl: 'Voedingsmiddelen', en: 'Manufacture of food products' },
		'1011': { level: 4, section: 'C', nl: 'Slachten', en: 'Processing and preserving of meat' },
		'1012': { level: 4, section: 'C', nl: 'Pluimvee', en: 'Processing of poultry meat' },
		J: { level: 1, section: 'J', nl: 'INFORMATIE', en: 'INFORMATION' },
		'5811': { level: 4, section: 'J', nl: 'Boeken', en: 'Book publishing' }
	},
	sbi25ToNace2: { '1011': ['1010'], '1012': ['1010'], '5811': ['5811'] },
	nace2Titles: { '1010': 'Slachterijen en vleesverwerking', '5811': 'Uitgeverijen van boeken' },
	nace2ToIsic4: { '1010': '1010', '5811': '5811' },
	isic4ToIsic31: { '1010': ['1511'], '5811': ['2211', '2212'] },
	isic31Titles: { '1511': 'Meat', '2211': 'Books', '2212': 'Newspapers' },
	isic31ToNaics: { '1511': ['311611'], '2211': ['511130'], '2212': ['511110'] },
	naicsTitles: { '311611': 'Animal slaughtering' },
	naicsToSic: { '311611': ['2011', '2015'], '511130': ['2731'], '511110': ['2711'] },
	sicTitles: { '2011': 'Meat packing plants', '2015': 'Poultry', '2731': 'Books', '2711': 'Newspapers' },
	sicAlias: {},
	damodaran: {
		'2011': [['Food Processing', 3]],
		'2015': [
			['Food Processing', 1],
			['Farming/Agriculture', 1]
		],
		'2731': [['Publshing & Newspapers', 2]],
		'2711': [
			['Publshing & Newspapers', 2],
			['Entertainment', 1]
		]
	}
};

describe('searchSbi', () => {
	it('matches by code prefix, with or without a dot', () => {
		expect(searchSbi(data, '10').map((i) => i.code)).toEqual(['10', '1011', '1012']);
		expect(searchSbi(data, '10.1').map((i) => i.code)).toEqual(['1011', '1012']);
	});
	it('matches all words in the English or Dutch title, case-insensitively', () => {
		expect(searchSbi(data, 'POULTRY meat').map((i) => i.code)).toEqual(['1012']);
		expect(searchSbi(data, 'boeken').map((i) => i.code)).toEqual(['5811']);
	});
	it('returns nothing for an empty or unmatched query', () => {
		expect(searchSbi(data, '  ')).toEqual([]);
		expect(searchSbi(data, 'zzz')).toEqual([]);
	});
});

describe('trace', () => {
	it('returns null for an unknown code', () => {
		expect(trace(data, '9999')).toBeNull();
	});
	it('follows one class through every hop and aggregates Damodaran industries', () => {
		const t = trace(data, '1011')!;
		expect(t.nace2.map((i) => i.code)).toEqual(['1010']);
		expect(t.isic31.map((i) => i.code)).toEqual(['1511']);
		expect(t.sic.map((i) => i.code)).toEqual(['2011', '2015']);
		expect(t.damodaran).toEqual([
			{ industry: 'Food Processing', companies: 4, share: 0.8 },
			{ industry: 'Farming/Agriculture', companies: 1, share: 0.2 }
		]);
	});
	it('expands a division to its classes and de-duplicates shared codes', () => {
		const t = trace(data, '10')!;
		expect(t.nace21.map((i) => i.code)).toEqual(['1011', '1012']);
		expect(t.nace2.map((i) => i.code)).toEqual(['1010']);
	});
	it('expands a section letter to its classes', () => {
		const t = trace(data, 'J')!;
		expect(t.nace21.map((i) => i.code)).toEqual(['5811']);
		expect(t.damodaran.map((m) => m.industry)).toEqual(['Publshing & Newspapers', 'Entertainment']);
		expect(t.damodaran.reduce((s, m) => s + m.share, 0)).toBeCloseTo(1);
	});
});

import { industries, reverseTrace } from './crosswalk';

describe('industries', () => {
	it('lists each Damodaran industry once, sorted', () => {
		expect(industries(data)).toEqual([
			'Entertainment',
			'Farming/Agriculture',
			'Food Processing',
			'Publshing & Newspapers'
		]);
	});
});

describe('reverseTrace', () => {
	it('returns null for an unknown industry', () => {
		expect(reverseTrace(data, 'Nope')).toBeNull();
	});
	it('lists the industry SIC codes with company counts', () => {
		const r = reverseTrace(data, 'Food Processing')!;
		expect(r.companies).toBe(4);
		expect(r.sic.map((s) => [s.code, s.companies])).toEqual([
			['2011', 3],
			['2015', 1]
		]);
	});
	it('ranks SBI 2025 classes by share, splitting evenly at one-to-many hops', () => {
		const r = reverseTrace(data, 'Food Processing')!;
		// Both SIC codes lead to NAICS 311611 -> ISIC 1511 -> ISIC 1010 -> SBI 1011 and 1012, half each.
		expect(r.sbi25.map((s) => s.code)).toEqual(['1011', '1012']);
		expect(r.sbi25[0]?.share).toBeCloseTo(0.5);
		expect(r.sbi25.reduce((s, x) => s + x.share, 0)).toBeCloseTo(1);
		expect(r.followed).toBeCloseTo(1);
	});
	it('reports the fraction that could not be followed and rescales the shares', () => {
		const partial: Crosswalk = { ...data, naicsToSic: { '311611': ['2011'] } }; // SIC 2015 now has no NAICS
		const r = reverseTrace(partial, 'Food Processing')!;
		expect(r.followed).toBeCloseTo(0.75);
		expect(r.sbi25.reduce((s, x) => s + x.share, 0)).toBeCloseTo(1);
	});
	it('drops weight that cannot be followed to an SBI class', () => {
		const r = reverseTrace(data, 'Entertainment')!;
		// SIC 2711 -> NAICS 511110 -> ISIC 2212 -> ISIC 4 5811 -> SBI 5811
		expect(r.sbi25.map((s) => s.code)).toEqual(['5811']);
	});
});

describe('SIC group codes', () => {
	const grouped: Crosswalk = {
		...data,
		sicAlias: { '2010': ['2011', '2015'] },
		damodaran: { ...data.damodaran, '2010': [['Food Processing', 4]] }
	};
	it('counts a group code for the real codes it stands for, going forward', () => {
		const t = trace(grouped, '1011')!;
		// 2011 and 2015 each get half of the 4 group-code companies: 3 + 1 + 2 + 2 Food Processing
		expect(t.damodaran.find((m) => m.industry === 'Food Processing')!.companies).toBeCloseTo(8);
	});
	it('follows a group code through its real codes, going backwards', () => {
		const r = reverseTrace({ ...grouped, damodaran: { '2010': [['Grouped', 4]] } }, 'Grouped')!;
		expect(r.followed).toBeCloseTo(1);
		expect(r.sbi25.map((x) => x.code)).toEqual(['1011', '1012']);
	});
});

describe('formatShare', () => {
	it('shows a share as a percentage with one decimal', () => {
		expect(formatShare(0.125)).toBe('12.5%');
		expect(formatShare(1)).toBe('100.0%');
	});
});

describe('search ranking', () => {
	it('ranks the exact code, a code prefix, the phrase, all words, then words in an "except" clause', () => {
		expect(matchRank('582', 'Software publishing', '', '582')).toBe(0);
		expect(matchRank('5821', 'Software publishing', '', '582')).toBe(1);
		expect(matchRank('582', 'Software publishing', '', 'software')).toBe(2);
		expect(matchRank('582', 'Publishing of software', '', 'software publishing')).toBe(3);
		expect(matchRank('581', 'Publishing of books, except software publishing', '', 'software')).toBe(4);
		expect(matchRank('581', 'Publishing of books', '', 'software')).toBeNull();
		expect(matchRank('581', 'Publishing of books', '', ' ')).toBeNull();
	});
	it('puts the best match first and keeps the SBI level', () => {
		const withExcept: Crosswalk = {
			...data,
			sbi25: {
				'581': { level: 3, section: 'J', nl: '', en: 'Publishing of books, except software publishing' },
				'582': { level: 3, section: 'J', nl: '', en: 'Software publishing' }
			}
		};
		expect(searchSbi(withExcept, 'software')).toEqual([
			{ code: '582', title: 'Software publishing', level: 3 },
			{ code: '581', title: 'Publishing of books, except software publishing', level: 3 }
		]);
	});
});

describe('industry matches', () => {
	const m = (industry: string, companies: number, share: number): Match => ({ industry, companies, share });

	it('formats tiny shares and fractional counts without misleading zeros', () => {
		expect(formatShare(0.0004)).toBe('<0.1%');
		expect(formatShare(0)).toBe('0.0%');
		expect(formatCompanies(0.6)).toBe('0.6');
		expect(formatCompanies(3)).toBe('3');
		expect(formatCompanies(1234.4)).toBe('1,234');
	});
	it('shows the top matches and folds the rest and the tiny ones away', () => {
		const list = [m('A', 50, 0.5), m('B', 30, 0.3), m('C', 19.95, 0.1995), m('D', 0.05, 0.0005)];
		expect(splitMatches(list, 2).top.map((x) => x.industry)).toEqual(['A', 'B']);
		expect(splitMatches(list, 2).rest.map((x) => x.industry)).toEqual(['C', 'D']);
		expect(splitMatches(list, 8, 0.001).top.map((x) => x.industry)).toEqual(['A', 'B', 'C']);
	});
	it('labels how clear the best match is', () => {
		expect(confidence([])).toBeNull();
		expect(confidence([m('A', 7, 0.7)])?.level).toBe('clear');
		expect(confidence([m('A', 5, 0.52)])).toEqual({ level: 'mixed', label: 'mixed match', share: 0.52 });
		expect(confidence([m('A', 2, 0.2)])?.level).toBe('weak');
	});
	it('summarises the chain with the codes reached at each step', () => {
		const t = trace(data, '5811');
		expect(t && chainSummary(t).map((s) => `${s.label}: ${String(s.count)}`)).toEqual([
			'NACE 2.1: 1',
			'SBI 2008: 1',
			'ISIC 4: 1',
			'ISIC 3.1: 2',
			'NAICS: 2',
			'SIC: 2'
		]);
	});
});

describe('NACE (#132)', () => {
	it('finds a NACE Rev. 2 class by code, with or without the dot, and leads to its SBI 2025 classes', () => {
		const hits = searchNace2(data, '10.10');
		expect(hits.map((h) => h.code)).toEqual(['1010']);
		expect(hits[0]?.title).toBe('Slachterijen en vleesverwerking');
		expect(hits[0]?.sbi25.map((s) => s.code)).toEqual(['1011', '1012']);
		expect(hits[0]?.sbi25[0]?.title).toBe('Processing and preserving of meat');
		expect(searchNace2(data, '1010').map((h) => h.code)).toEqual(['1010']);
	});
	it('finds it by words of its Dutch title, and nothing for an empty query', () => {
		expect(searchNace2(data, 'boeken').map((h) => h.code)).toEqual(['5811']);
		expect(searchNace2(data, '')).toEqual([]);
		expect(searchNace2(data, 'zzz')).toEqual([]);
	});
	it('puts both revisions side by side in a trace, with the Rev. 2 titles', () => {
		const t = trace(data, '10');
		expect(t?.nace).toEqual([
			{
				nace21: { code: '1011', title: 'Processing and preserving of meat' },
				nace2: [{ code: '1010', title: 'Slachterijen en vleesverwerking' }]
			},
			{
				nace21: { code: '1012', title: 'Processing of poultry meat' },
				nace2: [{ code: '1010', title: 'Slachterijen en vleesverwerking' }]
			}
		]);
		expect(t?.nace2).toEqual([{ code: '1010', title: 'Slachterijen en vleesverwerking' }]);
	});
	it('writes a code as NACE does', () => {
		expect(naceCode('6419')).toBe('64.19');
		expect(naceCode('641')).toBe('64.1');
		expect(naceCode('64')).toBe('64');
		expect(naceCode('K')).toBe('K');
	});
	it('lists the chain in order, from SBI 2025 to the Damodaran industry, with a hop between every two', () => {
		expect(CHAIN.map((s) => s.id)).toEqual([
			'sbi25',
			'nace21',
			'nace2',
			'isic4',
			'isic31',
			'naics',
			'sic',
			'damodaran'
		]);
		expect(CHAIN.slice(0, -1).every((s) => s.hop !== null)).toBe(true);
		expect(CHAIN.at(-1)?.hop).toBeNull();
	});
});
