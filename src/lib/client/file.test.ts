import { describe, expect, it } from 'vitest';
import { parseValuationNav, type ValuationNav } from '../valuation/nav';
import type { KvkExtract } from '../valuation/kvk';
import {
	CLIENT_FILE_NEWER,
	CLIENT_FILE_UNREADABLE,
	MAX_CLIENT_JSON,
	clientPdfName,
	parseClientFile,
	serializeClientFile
} from './file';

const extract: KvkExtract = {
	name: 'Voorbeeld B.V.',
	kvk: '12345678',
	activities: [
		{ code: '6201', title: 'Ontwikkelen van software', main: true },
		{ code: '7022', title: 'Advies', main: false }
	]
};
const base: ValuationNav = parseValuationNav(new URLSearchParams(), ['Software (System & Application)'], []);
const nav: ValuationNav = {
	...base,
	case: extract,
	sbi: ['6201'],
	why: '',
	industry: 'Software (System & Application)',
	peers: ['MSFT', 'SAP'],
	// the parser returns multiples in catalog order, so the test's state uses that order
	multiples: ['ev_ebitda', 'pe_trailing', 'ev_sales']
};

describe('serializeClientFile and parseClientFile', () => {
	it('round-trips a client', () => {
		const json = serializeClientFile(nav, 'kvk');
		expect(json).not.toBeNull();
		const read = parseClientFile(json ?? '');
		expect(read).toEqual({
			ok: true,
			file: { version: 1, extract, valuation: expect.any(String), industryFrom: 'kvk' }
		});
		if (!read.ok) return;
		const back = parseValuationNav(new URLSearchParams(read.file.valuation), ['Software (System & Application)'], []);
		expect(back).toEqual(nav);
	});

	it('keeps "no industry origin" as null', () => {
		const read = parseClientFile(serializeClientFile(nav, null) ?? '');
		expect(read.ok && read.file.industryFrom).toBeNull();
	});

	it('needs a case: a client always has a KvK extract', () => {
		expect(serializeClientFile({ ...nav, case: null }, 'kvk')).toBeNull();
	});

	it('refuses a newer version with its own message', () => {
		const json = JSON.stringify({ ...JSON.parse(serializeClientFile(nav, 'kvk') ?? '{}'), version: 2 });
		expect(parseClientFile(json)).toEqual({ ok: false, error: CLIENT_FILE_NEWER });
	});

	it.each([
		['not JSON', 'nope'],
		['not an object', '[1,2]'],
		['no version', JSON.stringify({ valuation: 'case=x', industryFrom: null })],
		['version 0', JSON.stringify({ version: 0, valuation: 'case=x', industryFrom: null })],
		['valuation not a string', JSON.stringify({ version: 1, valuation: 5, industryFrom: null })],
		['no case in valuation', JSON.stringify({ version: 1, valuation: 'peer=MSFT', industryFrom: null })],
		['a broken case', JSON.stringify({ version: 1, valuation: 'case=%%%', industryFrom: null })],
		['an unknown industry origin', JSON.stringify({ version: 1, valuation: 'case=x', industryFrom: 'guess' })]
	])('refuses %s', (_, json) => {
		expect(parseClientFile(json)).toEqual({ ok: false, error: CLIENT_FILE_UNREADABLE });
	});

	it('refuses a file that is too large before parsing it', () => {
		expect(parseClientFile(' '.repeat(MAX_CLIENT_JSON + 1))).toEqual({ ok: false, error: CLIENT_FILE_UNREADABLE });
	});

	it('does not write a file that parseClientFile would refuse for its size', () => {
		// parsing caps every field, but a nav built by hand is not capped, so serializing checks the size itself
		expect(serializeClientFile({ ...nav, why: 'x'.repeat(MAX_CLIENT_JSON) }, 'kvk')).toBeNull();
		expect(serializeClientFile(nav, 'kvk')).not.toBeNull();
	});

	it('ignores unknown fields', () => {
		const json = JSON.stringify({ ...JSON.parse(serializeClientFile(nav, 'kvk') ?? '{}'), note: 'later' });
		expect(parseClientFile(json).ok).toBe(true);
	});
});

describe('clientPdfName', () => {
	it('names the saved file after the company', () => {
		expect(clientPdfName('Voorbeeld B.V.')).toBe('Voorbeeld B.V. (valuation).pdf');
	});
	it('drops characters a file system refuses, and falls back to "client"', () => {
		expect(clientPdfName('A/B: "C" <D>|E?*')).toBe('AB C DE (valuation).pdf');
		expect(clientPdfName(' /// ')).toBe('client (valuation).pdf');
	});
	it('caps a long name', () => {
		expect(clientPdfName('x'.repeat(200))).toBe(`${'x'.repeat(80)} (valuation).pdf`);
	});
});
