// src/lib/server/kvk-pdf.ts
// Reads an uploaded KvK extract (#203) once, in memory: the PDF's text goes to `parseKvkText`, which keeps only the
// company name, KvK number and activities. The file and its text are never stored, logged or returned. An extract is
// a few pages, so anything larger is refused before it is parsed.
import { parseKvkText, type KvkRead } from '../valuation/kvk';

/** A KvK extract is well under this; the limit keeps a large or hostile file from being parsed at all. */
export const MAX_KVK_BYTES = 2 * 1024 * 1024;
export const MAX_KVK_PAGES = 10;

/** Extracts the text of a PDF, one string per page (injected, so tests need no PDF). */
export type PdfText = (bytes: Uint8Array) => Promise<{ readonly pages: number; readonly text: string }>;

const UNREADABLE = 'That PDF could not be read. Upload the extract as downloaded from KvK.';

const isPdf = (bytes: Uint8Array): boolean =>
	bytes.length > 4 && String.fromCharCode(...bytes.subarray(0, 5)) === '%PDF-';

/**
 * pdf.js through unpdf (pinned). Its options no longer include `isEvalSupported`, the switch that was the
 * CVE-2024-4367 mitigation in pdf.js 4; when updating unpdf, check the bundled pdf.js has no such eval path. Font faces
 * are not loaded, since only the text is wanted.
 */
export const unpdfText: PdfText = async (bytes) => {
	const { extractText, getDocumentProxy } = await import('unpdf');
	const pdf = await getDocumentProxy(bytes, { disableFontFace: true });
	try {
		if (pdf.numPages > MAX_KVK_PAGES) return { pages: pdf.numPages, text: '' };
		const { totalPages, text } = await extractText(pdf, { mergePages: false });
		return { pages: totalPages, text: text.join('\n') };
	} finally {
		await pdf.cleanup();
	}
};

/** The size and file-type checks done before a PDF is parsed at all; a message, or null when it may be read. */
export function checkKvkUpload(bytes: Uint8Array): string | null {
	if (bytes.length > MAX_KVK_BYTES) return 'That file is too large for a KvK extract.';
	if (!isPdf(bytes)) return 'Upload the KvK extract as a PDF.';
	return null;
}

/** The case fields from an uploaded extract, or a message for the analyst. */
export async function readKvkPdf(bytes: Uint8Array, pdfText: PdfText = unpdfText): Promise<KvkRead> {
	const refused = checkKvkUpload(bytes);
	if (refused !== null) return { ok: false, error: refused };
	let read: { readonly pages: number; readonly text: string };
	try {
		read = await pdfText(bytes);
	} catch {
		return { ok: false, error: UNREADABLE };
	}
	if (read.pages > MAX_KVK_PAGES) return { ok: false, error: 'That PDF is too long for a KvK extract.' };
	if (read.text.trim() === '') {
		return { ok: false, error: 'That PDF has no text to read (a scan?). Upload the extract as downloaded from KvK.' };
	}
	return parseKvkText(read.text);
}
