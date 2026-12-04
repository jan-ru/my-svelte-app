import { describe, expect, it } from 'vitest';
import { MAX_CASE_ENCODED, MAX_REASON, MAX_SBI, decodeCase, encodeCase, readReason, readSbi } from './case';
import { toBase64Url } from './company';

const extract = {
	name: 'Voorbeeld B.V. | "quotes" & ünïcode',
	kvk: '12345678',
	activities: [
		{ code: '62010', title: 'Ontwikkelen van software', main: true },
		{ code: '6202', title: 'Advisering', main: false }
	]
};
const packed = (value: unknown) => toBase64Url(JSON.stringify(value));

describe('encodeCase and decodeCase', () => {
	it('round-trip a case, URL-safe', () => {
		const encoded = encodeCase(extract);
		expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/);
		expect(decodeCase(encoded)).toEqual(extract);
	});
	it('refuse anything that is not exactly a case', () => {
		const good = ['Name', '12345678', [['6201', 'Software', 1]]];
		expect(decodeCase(packed(good))).not.toBeNull();
		for (const bad of [
			['', '12345678', [['6201', 'Software', 1]]],
			['Name', '1234567', [['6201', 'Software', 1]]],
			['Name', '12345678', []],
			['Name', '12345678', [['62', 'Software', 1]]],
			['Name', '12345678', [['6201', 'Software', 0]]],
			[
				'Name',
				'12345678',
				[
					['6201', 'A', 1],
					['6202', 'B', 1]
				]
			],
			['Name', '12345678', [['6201', 'Software', true]]],
			{ name: 'Name' }
		])
			expect(decodeCase(packed(bad))).toBeNull();
		expect(decodeCase(null)).toBeNull();
		expect(decodeCase('%%%')).toBeNull();
		expect(decodeCase(packed('x'.repeat(MAX_CASE_ENCODED)))).toBeNull();
	});
});

describe('readSbi and readReason', () => {
	it('keep four-digit classes once, drop the empty marker and cap the list', () => {
		expect(readSbi(['', '62.10', '6210', 'x', '62101', '6220'])).toEqual(['6210', '6220']);
		expect(readSbi(Array.from({ length: 20 }, (_, i) => String(1000 + i)))).toHaveLength(MAX_SBI);
	});
	it('put the reason on one line and cap it', () => {
		expect(readReason('  Mostly\n consulting  ')).toBe('Mostly consulting');
		expect(readReason('x'.repeat(500))).toHaveLength(MAX_REASON);
		expect(readReason(null)).toBe('');
	});
});
