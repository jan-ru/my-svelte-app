import { describe, expect, it } from 'vitest';
import { MAX_KVK_BYTES, MAX_KVK_PAGES, readKvkPdf, unpdfText, type PdfText } from './kvk-pdf';

/** A minimal one-page PDF with a line of Helvetica text per entry, so the real pdf.js path is exercised. */
function pdfWith(lines: readonly string[]): Uint8Array {
	const escape = (s: string) => s.replace(/[()\\]/g, (c) => `\\${c}`);
	const content = `BT /F1 11 Tf 14 TL 72 760 Td ${lines.map((l) => `(${escape(l)}) '`).join(' ')} ET`;
	const objects = [
		'<< /Type /Catalog /Pages 2 0 R >>',
		'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
		'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
		`<< /Length ${String(content.length)} >>\nstream\n${content}\nendstream`,
		'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'
	];
	let out = '%PDF-1.4\n';
	const offsets = objects.map((body, i) => {
		const at = out.length;
		out += `${String(i + 1)} 0 obj\n${body}\nendobj\n`;
		return at;
	});
	const xref = out.length;
	out += `xref\n0 ${String(objects.length + 1)}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
	out += `trailer\n<< /Size ${String(objects.length + 1)} /Root 1 0 R >>\nstartxref\n${String(xref)}\n%%EOF\n`;
	return new TextEncoder().encode(out);
}

const pdfBytes = new TextEncoder().encode('%PDF-1.7 ...');
const text =
	(value: string, pages = 1): PdfText =>
	async () => ({ pages, text: value });

describe('readKvkPdf', () => {
	it('reads the case fields from a real PDF through pdf.js', async () => {
		const pdf = pdfWith([
			'KvK-nummer 12345678',
			'Statutaire naam Voorbeeld B.V.',
			'SBI-code: 62010 - Ontwikkelen van software'
		]);
		await expect(readKvkPdf(pdf)).resolves.toEqual({
			ok: true,
			extract: {
				name: 'Voorbeeld B.V.',
				kvk: '12345678',
				activities: [{ code: '62010', title: 'Ontwikkelen van software', main: true }]
			}
		});
	});
	it('gives pdf.js the pages as lines', async () => {
		const read = await unpdfText(pdfWith(['first line', 'second line']));
		expect(read.pages).toBe(1);
		expect(
			read.text
				.split('\n')
				.map((l) => l.trim())
				.filter(Boolean)
		).toEqual(['first line', 'second line']);
	});
	it('refuses a file that is too large or not a PDF before reading it', async () => {
		const never: PdfText = () => Promise.reject(new Error('must not be read'));
		await expect(readKvkPdf(new Uint8Array(MAX_KVK_BYTES + 1), never)).resolves.toMatchObject({
			ok: false,
			error: /too large/
		});
		await expect(readKvkPdf(new TextEncoder().encode('PK zip file'), never)).resolves.toMatchObject({
			ok: false,
			error: /as a PDF/
		});
	});
	it('says the PDF could not be read without passing on what pdf.js said', async () => {
		const broken: PdfText = () => Promise.reject(new Error('Invalid XRef stream at /secret/path'));
		const read = await readKvkPdf(pdfBytes, broken);
		expect(read).toEqual({
			ok: false,
			error: 'That PDF could not be read. Upload the extract as downloaded from KvK.'
		});
		await expect(readKvkPdf(new TextEncoder().encode('%PDF-1.4 truncated'))).resolves.toMatchObject({ ok: false });
	});
	it('refuses a long document and a scan without text', async () => {
		await expect(readKvkPdf(pdfBytes, text('KvK-nummer 12345678', MAX_KVK_PAGES + 1))).resolves.toMatchObject({
			ok: false,
			error: /too long/
		});
		await expect(readKvkPdf(pdfBytes, text('   '))).resolves.toMatchObject({ ok: false, error: /no text/ });
	});
	it('passes the text to the parser', async () => {
		await expect(readKvkPdf(pdfBytes, text('Nothing useful'))).resolves.toMatchObject({
			ok: false,
			error: /KvK extract/
		});
	});
});
