import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { CLIENT_FILE_UNREADABLE, serializeClientFile } from '../client/file';
import { writeClientPdf } from '../client/pdf-write';
import { textPdf } from '../client/testing/pdf';
import { parseValuationNav } from '../valuation/nav';
import { openClientPdf, unpdfAttachment, type PdfAttachment } from './client-pdf';
import { MAX_KVK_BYTES, MAX_KVK_PAGES, type PdfText } from './kvk-pdf';

const EXTRACT_LINES = [
	'Uittreksel Handelsregister Kamer van Koophandel',
	'KvK-nummer 12345678',
	'Statutaire naam Voorbeeld B.V.',
	'SBI-code: 6201 - Ontwikkelen, produceren en uitgeven van software'
];
const extract = {
	name: 'Voorbeeld B.V.',
	kvk: '12345678',
	activities: [{ code: '6201', title: 'Ontwikkelen, produceren en uitgeven van software', main: true }]
};
const nav = { ...parseValuationNav(new URLSearchParams()), case: extract };

describe('openClientPdf', () => {
	it('starts a new client from a plain extract, through the real pdf.js path', async () => {
		const opened = await openClientPdf(await textPdf(EXTRACT_LINES));
		expect(opened).toMatchObject({ ok: true, kind: 'new', extract: { name: 'Voorbeeld B.V.', kvk: '12345678' } });
	});

	it('reopens a saved client from its attachment, through the real pdf-lib and pdf.js paths', async () => {
		const saved = await writeClientPdf(await textPdf(EXTRACT_LINES), serializeClientFile(nav, 'kvk') ?? '', new Date());
		if (!saved.ok) throw new Error('save failed');
		const opened = await openClientPdf(saved.bytes);
		expect(opened).toMatchObject({ ok: true, kind: 'saved', file: { extract, industryFrom: 'kvk' } });
	});

	it('refuses a saved client that is over the page limit, as it does a plain extract', async () => {
		const doc = await PDFDocument.create();
		Array.from({ length: MAX_KVK_PAGES + 1 }).forEach(() => doc.addPage());
		const saved = await writeClientPdf(await doc.save(), serializeClientFile(nav, 'kvk') ?? '', new Date());
		if (!saved.ok) throw new Error('save failed');
		expect(await openClientPdf(saved.bytes)).toEqual({ ok: false, error: 'That PDF is too long for a KvK extract.' });
	});

	it('falls back to the extract, with a message, when the attachment cannot be read', async () => {
		const saved = await writeClientPdf(await textPdf(EXTRACT_LINES), 'not json', new Date());
		if (!saved.ok) throw new Error('save failed');
		const opened = await openClientPdf(saved.bytes);
		expect(opened).toMatchObject({ ok: true, kind: 'new', dataError: CLIENT_FILE_UNREADABLE });
	});

	it('refuses a file that is too large or not a PDF before reading it', async () => {
		let read = false;
		const attachment: PdfAttachment = async () => {
			read = true;
			return null;
		};
		expect(await openClientPdf(new Uint8Array(MAX_KVK_BYTES + 1), { attachment })).toMatchObject({ ok: false });
		expect(await openClientPdf(new TextEncoder().encode('hello'), { attachment })).toMatchObject({ ok: false });
		expect(read).toBe(false);
	});

	it('treats an attachment pdf.js cannot read as no attachment, without passing on its error', async () => {
		const attachment: PdfAttachment = () => Promise.reject(new Error('secret upstream detail'));
		const text: PdfText = async () => ({ pages: 1, text: EXTRACT_LINES.join('\n') });
		const opened = await openClientPdf(await textPdf(['x']), { attachment, text });
		expect(opened).toMatchObject({ ok: true, kind: 'new' });
		expect(JSON.stringify(opened)).not.toContain('secret');
	});

	it('ignores an oversized attachment', async () => {
		const attachment: PdfAttachment = async () => new Uint8Array(20_000).fill(32);
		const text: PdfText = async () => ({ pages: 1, text: EXTRACT_LINES.join('\n') });
		const opened = await openClientPdf(await textPdf(['x']), { attachment, text });
		expect(opened).toMatchObject({ ok: true, kind: 'new', dataError: CLIENT_FILE_UNREADABLE });
	});
});

describe('unpdfAttachment', () => {
	it('is null for a PDF without one', async () => {
		expect(await unpdfAttachment(await textPdf(['x']), 'valuation.json')).toBeNull();
	});
});
