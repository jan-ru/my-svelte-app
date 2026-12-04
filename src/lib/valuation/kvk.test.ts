import { describe, expect, it } from 'vitest';
import { MAX_ACTIVITIES, MAX_KVK_NAME, parseKvkText } from './kvk';

// A constructed extract in the layout of a KvK "uittreksel Handelsregister", with people in it that must never be read.
const DUTCH = `Uittreksel Handelsregister
Kamer van Koophandel
KvK-nummer 12345678
Pagina 1 (van 1)
Rechtspersoon
RSIN 123456789
Rechtsvorm Besloten Vennootschap
Statutaire naam Voorbeeld Software B.V.
Onderneming
Handelsnamen Voorbeeld Software B.V., Voorbeeld Apps
Activiteiten SBI-code: 62010 - Ontwikkelen, produceren en uitgeven van software
SBI-code: 6202 - Advisering op het gebied van informatietechnologie
Vestiging
Vestigingsnummer 000012345678
Bezoekadres Voorbeeldstraat 1, 1234AB Amsterdam
Bestuurder
Naam Jansen, Jan
Geboortedatum 01-01-1980
`;

describe('parseKvkText', () => {
	it('reads the legal name, the KvK number and the activities, the first as the main one', () => {
		const read = parseKvkText(DUTCH);
		expect(read).toEqual({
			ok: true,
			extract: {
				name: 'Voorbeeld Software B.V.',
				kvk: '12345678',
				activities: [
					{ code: '62010', title: 'Ontwikkelen, produceren en uitgeven van software', main: true },
					{ code: '6202', title: 'Advisering op het gebied van informatietechnologie', main: false }
				]
			}
		});
	});
	it('never reads the people on the extract, nor their addresses and dates', () => {
		const text = JSON.stringify(parseKvkText(DUTCH));
		for (const personal of ['Jansen', '1980', 'Voorbeeldstraat', '123456789']) expect(text).not.toContain(personal);
	});
	it('does not take a director’s "Naam" when the extract has no company name label', () => {
		const owner = 'KvK-nummer 87654321\nSBI-code: 4711 - Supermarkten\nEigenaar\nNaam Pietersen, Piet\n';
		expect(parseKvkText(owner)).toMatchObject({ ok: true, extract: { name: 'KvK 87654321' } });
	});
	it('reads text where the PDF ran each label into its value', () => {
		const run = 'KvK-nummer12345678\nHandelsnaamBakkerij De Korenaar\nSBI-code:10711 -Broodbakkerijen\n';
		expect(parseKvkText(run)).toMatchObject({
			ok: true,
			extract: { name: 'Bakkerij De Korenaar', activities: [{ code: '10711', title: 'Broodbakkerijen', main: true }] }
		});
	});
	it('does not read "Naamloze vennootschap" as a name label', () => {
		const nv = 'KvK-nummer 11223344\nRechtsvorm Naamloze vennootschap\nSBI-code: 6420 - Financiële holdings\n';
		expect(parseKvkText(nv)).toMatchObject({ ok: true, extract: { name: 'KvK 11223344' } });
	});
	it('puts an activity marked as the main one first', () => {
		const marked =
			'KvK-nummer 12345678\nNaam Test B.V.\nSBI-code: 4711 - Supermarkten\nSBI-code: 1071 - Bakkerijen (hoofdactiviteit)\n';
		const read = parseKvkText(marked);
		expect(read.ok && read.extract.activities.map((a) => [a.code, a.main, a.title])).toEqual([
			['1071', true, 'Bakkerijen'],
			['4711', false, 'Supermarkten']
		]);
	});
	it('reads the English extract and dotted codes', () => {
		const english =
			'Business Register extract\nChamber of Commerce number: 1234 5678\nLegal name: Example Holding N.V.\nActivities SBI code: 64.20 - Financial holdings\n';
		expect(parseKvkText(english)).toMatchObject({
			ok: true,
			extract: { name: 'Example Holding N.V.', kvk: '12345678', activities: [{ code: '6420', main: true }] }
		});
	});
	it('drops repeated codes and caps the activities and the name', () => {
		const many = Array.from({ length: 15 }, (_, i) => `SBI-code: ${String(4700 + i)} - Winkel ${String(i)}`).join('\n');
		const read = parseKvkText(`KvK-nummer 12345678\nNaam ${'X'.repeat(200)}\n${many}\nSBI-code: 4700 - again\n`);
		expect(read.ok && read.extract.activities).toHaveLength(MAX_ACTIVITIES);
		expect(read.ok && read.extract.name).toHaveLength(MAX_KVK_NAME);
	});
	it('says what is missing', () => {
		expect(parseKvkText('A letter about something else')).toMatchObject({
			ok: false,
			error: /does not look like a KvK extract/
		});
		expect(parseKvkText('KvK-nummer 12345678')).toMatchObject({ ok: false, error: /No SBI code/ });
		expect(parseKvkText('SBI-code: 6201 - Software')).toMatchObject({ ok: false, error: /No KvK number/ });
	});
});
