import { describe, expect, it } from 'vitest';
import { CLIENT_ATTACHMENT } from './file';
import { writeClientPdf } from './pdf-write';
import {
	attachments,
	danglingRefs,
	embeddedFileStreams,
	hasAcroForm,
	signatureFieldCount,
	signedPdf,
	textPdf
} from './testing/pdf';

const now = new Date('2026-12-06T12:00:00Z');

describe('writeClientPdf', () => {
	it('adds valuation.json to a plain extract', async () => {
		const out = await writeClientPdf(await textPdf(['Voorbeeld B.V.']), '{"version":1}', now);
		expect(out.ok).toBe(true);
		if (!out.ok) return;
		expect(await attachments(out.bytes)).toEqual([CLIENT_ATTACHMENT]);
	});

	it('replaces the attachment on a second save instead of adding another', async () => {
		const first = await writeClientPdf(await textPdf(['x']), '{"version":1,"n":1}', now);
		if (!first.ok) throw new Error('first save failed');
		const second = await writeClientPdf(first.bytes, '{"version":1,"n":2}', now);
		if (!second.ok) throw new Error('second save failed');
		expect(await attachments(second.bytes)).toEqual([CLIENT_ATTACHMENT]);
		// and the first save's data stream is gone from the file, not only from the attachment list
		expect(await embeddedFileStreams(second.bytes)).toBe(1);
		// and the catalog's /AF list holds no reference to the dropped file specification
		expect(await danglingRefs(second.bytes)).toBe(0);
	});

	it('removes signature fields, so viewers do not report a broken signature', async () => {
		const signed = await signedPdf(['x']);
		expect(await signatureFieldCount(signed)).toBe(1);
		const out = await writeClientPdf(signed, '{}', now);
		if (!out.ok) throw new Error('save failed');
		expect(await signatureFieldCount(out.bytes)).toBe(0);
		expect(await danglingRefs(out.bytes)).toBe(0);
	});

	it('adds no AcroForm to a file that had none', async () => {
		const plain = await textPdf(['x']);
		expect(await hasAcroForm(plain)).toBe(false);
		const out = await writeClientPdf(plain, '{}', now);
		if (!out.ok) throw new Error('save failed');
		expect(await hasAcroForm(out.bytes)).toBe(false);
	});

	it('refuses something that is not a PDF with a fixed message', async () => {
		const out = await writeClientPdf(new TextEncoder().encode('hello'), '{}', now);
		expect(out).toEqual({ ok: false, error: "That PDF can't be saved with the client's data." });
	});
});
