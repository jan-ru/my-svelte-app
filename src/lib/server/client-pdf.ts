// Opens a client PDF (docs/superpowers/specs/2026-12-06-client-files-design.md) once, in memory: a saved client
// comes back from its `valuation.json` attachment; a plain KvK extract starts a new client through `readKvkPdf`.
// Nothing is stored, logged or returned from the file except what `parseClientFile` and `parseKvkText` keep.
import { CLIENT_ATTACHMENT, MAX_CLIENT_JSON, parseClientFile, type ClientFile } from '../client/file';
import type { KvkExtract } from '../valuation/kvk';
import { MAX_KVK_PAGES, checkKvkUpload, readKvkPdf, unpdfText, type PdfText } from './kvk-pdf';

/** Reads one document-level attachment by name (injected, so tests can fail it). */
export type PdfAttachment = (bytes: Uint8Array, name: string) => Promise<Uint8Array | null>;

export type ClientOpen =
	| { readonly ok: true; readonly kind: 'saved'; readonly file: ClientFile }
	| { readonly ok: true; readonly kind: 'new'; readonly extract: KvkExtract; readonly dataError?: string }
	| { readonly ok: false; readonly error: string };

/** pdf.js through unpdf. pdf.js may take over the buffer it is given, so it gets a copy. */
export const unpdfAttachment: PdfAttachment = async (bytes, name) => {
	const { getDocumentProxy } = await import('unpdf');
	const pdf = await getDocumentProxy(bytes.slice(), { disableFontFace: true });
	try {
		// too long for a KvK extract: no saved data, so `readKvkPdf` refuses it with its own message
		if (pdf.numPages > MAX_KVK_PAGES) return null;
		// pdf.js 5 (unpdf 2.2.3) lists attachments without their bytes; the map key is the id for getAttachmentContent.
		const all = await pdf.getAttachments();
		const found = all === null ? undefined : [...all.entries()].find(([, a]) => a.filename === name);
		if (found === undefined) return null;
		const [id, entry] = found;
		return entry.content ?? (await pdf.getAttachmentContent(id));
	} finally {
		await pdf.cleanup();
	}
};

async function attachmentText(bytes: Uint8Array, attachment: PdfAttachment): Promise<string | null> {
	let content: Uint8Array | null;
	try {
		content = await attachment(bytes, CLIENT_ATTACHMENT);
	} catch {
		return null;
	}
	if (content === null) return null;
	// oversized or not UTF-8: give parseClientFile something it refuses, so the analyst is told
	if (content.length > MAX_CLIENT_JSON) return ' '.repeat(MAX_CLIENT_JSON + 1);
	try {
		return new TextDecoder('utf-8', { fatal: true }).decode(content);
	} catch {
		return '';
	}
}

export async function openClientPdf(
	bytes: Uint8Array,
	deps: { readonly attachment?: PdfAttachment; readonly text?: PdfText } = {}
): Promise<ClientOpen> {
	const refused = checkKvkUpload(bytes);
	if (refused !== null) return { ok: false, error: refused };
	const json = await attachmentText(bytes, deps.attachment ?? unpdfAttachment);
	const saved = json === null ? null : parseClientFile(json);
	if (saved?.ok) return { ok: true, kind: 'saved', file: saved.file };
	const read = await readKvkPdf(bytes.slice(), deps.text ?? unpdfText);
	if (!read.ok) return read;
	return saved === null
		? { ok: true, kind: 'new', extract: read.extract }
		: { ok: true, kind: 'new', extract: read.extract, dataError: saved.error };
}
