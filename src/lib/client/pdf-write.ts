// Saves a client (docs/superpowers/specs/2026-12-06-client-files-design.md): the KvK PDF with `valuation.json`
// embedded, written in the browser so the PDF does not go back to the server. Rewriting the file breaks any digital
// signature, so signature fields are removed and viewers do not warn about it; the analyst keeps the original.
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRef } from 'pdf-lib';
import { CLIENT_ATTACHMENT } from './file';

export type PdfWrite =
	{ readonly ok: true; readonly bytes: Uint8Array } | { readonly ok: false; readonly error: string };

const CANNOT_SAVE = "That PDF can't be saved with the client's data.";

const nameText = (value: unknown): string | null =>
	typeof value === 'object' && value !== null && 'decodeText' in value && typeof value.decodeText === 'function'
		? String((value as { decodeText(): unknown }).decodeText())
		: null;

/** Deletes an indirect object, so `save` no longer writes it (pdf-lib writes every registered object). */
const drop = (doc: PDFDocument, ref: unknown): void => {
	if (ref instanceof PDFRef) doc.context.delete(ref);
};

/** Removes the given objects from a PDF array (a page's `/Annots`, the form's `/Fields`), whichever way they sit in it. */
function removeRefs(array: PDFArray | undefined, refs: ReadonlySet<string>): void {
	if (!array) return;
	for (let i = array.size() - 1; i >= 0; i--) {
		const item = array.get(i);
		if (item instanceof PDFRef && refs.has(item.tag)) array.remove(i);
	}
}

/**
 * Drops every earlier `valuation.json` from the document's attachment list (a flat name tree, as pdf-lib writes),
 * together with its file specification (and its `/AF` entry) and data stream, so older data does not stay inside the file.
 */
function removeAttachment(doc: PDFDocument): void {
	const names = doc.catalog.lookupMaybe(PDFName.of('Names'), PDFDict);
	const files = names?.lookupMaybe(PDFName.of('EmbeddedFiles'), PDFDict);
	const list = files?.lookupMaybe(PDFName.of('Names'), PDFArray);
	if (!list) return;
	for (let i = list.size() - 2; i >= 0; i -= 2) {
		if (nameText(list.get(i)) !== CLIENT_ATTACHMENT) continue;
		const specRef = list.get(i + 1);
		const ef = doc.context.lookupMaybe(specRef, PDFDict)?.lookupMaybe(PDFName.of('EF'), PDFDict);
		drop(doc, ef?.get(PDFName.of('F')));
		// pdf-lib's attach also lists the file specification in the catalog's /AF
		if (specRef instanceof PDFRef)
			removeRefs(doc.catalog.lookupMaybe(PDFName.of('AF'), PDFArray), new Set([specRef.tag]));
		drop(doc, specRef);
		list.remove(i + 1);
		list.remove(i);
	}
}

/** The signature field's own object plus its widgets, when they are separate objects. */
function signatureRefs(field: PDFDict, ref: PDFRef): readonly PDFRef[] {
	const kids = field.lookupMaybe(PDFName.of('Kids'), PDFArray);
	const kidRefs = (kids?.asArray() ?? []).filter((kid): kid is PDFRef => kid instanceof PDFRef);
	return [ref, ...kidRefs];
}

/**
 * Removes the signature fields (`/FT /Sig`) low-level: out of `/AcroForm /Fields`, out of every page's `/Annots`, and
 * out of the file. It reads the catalog directly and never calls `getForm()`, which would create an AcroForm and make
 * `save` regenerate form appearances (and embed a font) in every file; `PDFForm.removeField` also throws on a widget
 * without an appearance stream.
 */
function removeSignatures(doc: PDFDocument): void {
	const acroForm = doc.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict);
	if (!acroForm) return;
	const fields = acroForm.lookupMaybe(PDFName.of('Fields'), PDFArray);
	const signatures = (fields?.asArray() ?? []).flatMap((ref) => {
		const dict = ref instanceof PDFRef ? doc.context.lookupMaybe(ref, PDFDict) : undefined;
		return ref instanceof PDFRef && dict?.get(PDFName.of('FT')) === PDFName.of('Sig') ? [{ ref, dict }] : [];
	});
	const refs = signatures.flatMap(({ ref, dict }) => signatureRefs(dict, ref));
	const tags = new Set(refs.map((ref) => ref.tag));
	removeRefs(fields, tags);
	doc.getPages().forEach((page) => {
		removeRefs(page.node.lookupMaybe(PDFName.of('Annots'), PDFArray), tags);
	});
	// the signature value (/V) holds the signer's certificate data; it goes with the field
	signatures.forEach(({ dict }) => {
		drop(doc, dict.get(PDFName.of('V')));
	});
	refs.forEach((ref) => {
		drop(doc, ref);
	});
	acroForm.delete(PDFName.of('SigFlags'));
	doc.catalog.delete(PDFName.of('Perms'));
}

export async function writeClientPdf(pdf: Uint8Array, json: string, now: Date): Promise<PdfWrite> {
	try {
		const doc = await PDFDocument.load(pdf, { updateMetadata: false });
		removeAttachment(doc);
		removeSignatures(doc);
		await doc.attach(new TextEncoder().encode(json), CLIENT_ATTACHMENT, {
			mimeType: 'application/json',
			description: 'Valuation settings for this client',
			creationDate: now,
			modificationDate: now
		});
		return { ok: true, bytes: await doc.save({ updateFieldAppearances: false }) };
	} catch {
		return { ok: false, error: CANNOT_SAVE };
	}
}
