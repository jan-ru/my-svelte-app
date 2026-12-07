// Small PDFs for tests, built with pdf-lib: never a real KvK extract.
import {
	PDFArray,
	PDFDict,
	PDFDocument,
	PDFHexString,
	PDFName,
	PDFRawStream,
	PDFRef,
	PDFStream,
	PDFSignature,
	PDFString,
	StandardFonts
} from 'pdf-lib';

/** One page with a line of text per entry, so pdf.js can read the text back. */
export async function textPdf(lines: readonly string[]): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	const page = doc.addPage([612, 792]);
	lines.forEach((line, i) => {
		page.drawText(line, { x: 72, y: 760 - i * 14, size: 11, font });
	});
	return doc.save();
}

/** Like `textPdf`, plus an (unsigned, invisible) signature field, as a signed KvK extract has. */
export async function signedPdf(lines: readonly string[]): Promise<Uint8Array> {
	const doc = await PDFDocument.load(await textPdf(lines));
	const page = doc.getPage(0);
	const field = doc.context.obj({
		FT: 'Sig',
		T: PDFString.of('Signature1'),
		Type: 'Annot',
		Subtype: 'Widget',
		Rect: [0, 0, 0, 0],
		P: page.ref
	});
	const ref = doc.context.register(field);
	page.node.addAnnot(ref);
	doc.catalog.set(PDFName.of('AcroForm'), doc.context.obj({ Fields: [ref], SigFlags: 3 }));
	return doc.save();
}

/** The names of the document-level attachments. */
export async function attachments(pdf: Uint8Array): Promise<readonly string[]> {
	const doc = await PDFDocument.load(pdf);
	const names = doc.catalog.lookupMaybe(PDFName.of('Names'), PDFDict);
	const files = names?.lookupMaybe(PDFName.of('EmbeddedFiles'), PDFDict);
	const list = files?.lookupMaybe(PDFName.of('Names'), PDFArray);
	if (!list) return [];
	return list
		.asArray()
		.filter((_, i) => i % 2 === 0)
		.map((n) => (n instanceof PDFString || n instanceof PDFHexString ? n.decodeText() : ''));
}

/** How many `/Type /EmbeddedFile` streams the file holds, referenced or not. */
export async function embeddedFileStreams(pdf: Uint8Array): Promise<number> {
	const doc = await PDFDocument.load(pdf);
	return doc.context
		.enumerateIndirectObjects()
		.filter(([, obj]) => obj instanceof PDFRawStream && obj.dict.get(PDFName.of('Type')) === PDFName.of('EmbeddedFile'))
		.length;
}

export async function signatureFieldCount(pdf: Uint8Array): Promise<number> {
	const doc = await PDFDocument.load(pdf);
	return doc
		.getForm()
		.getFields()
		.filter((f) => f instanceof PDFSignature).length;
}

/** Whether the catalog has an `/AcroForm`; reads the file without `getForm()`, which would create one. */
export async function hasAcroForm(pdf: Uint8Array): Promise<boolean> {
	const doc = await PDFDocument.load(pdf);
	return doc.catalog.has(PDFName.of('AcroForm'));
}

/** How many references in the file point at an object that is not there (a dangling reference). */
export async function danglingRefs(pdf: Uint8Array): Promise<number> {
	const doc = await PDFDocument.load(pdf);
	const count = (obj: unknown): number => {
		if (obj instanceof PDFRef) return doc.context.lookup(obj) === undefined ? 1 : 0;
		if (obj instanceof PDFStream) return count(obj.dict);
		if (obj instanceof PDFDict) return obj.entries().reduce((n, [, value]) => n + count(value), 0);
		if (obj instanceof PDFArray) return obj.asArray().reduce((n, value) => n + count(value), 0);
		return 0;
	};
	return doc.context.enumerateIndirectObjects().reduce((n, [, obj]) => n + count(obj), 0);
}
