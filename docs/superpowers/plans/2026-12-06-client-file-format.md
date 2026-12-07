# Client file format (PR 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Define the client file (`valuation.json` embedded in the KvK PDF), write it into a PDF in the browser, and read it back on the server, with tests. No UI.

**Architecture:** The Valuation page already keeps its whole state in the URL (`ValuationNav`, `valuationHref`, `parseValuationNav` in `src/lib/valuation/nav.ts`), so `valuation.json` stores that query string plus how the industry was chosen, and reuses the page's own checks instead of repeating them. Writing (pdf-lib) runs in the browser, so it lives outside `src/lib/server/`; reading (unpdf, already used for KvK extracts) runs on the server next to `kvk-pdf.ts`.

**Tech Stack:** TypeScript, Vitest (node), pdf-lib 1.17.1 (new, writing), unpdf 2.2.3 (existing, reading).

**Spec:** `docs/superpowers/specs/2026-12-06-client-files-design.md`

## Global Constraints

- TypeScript only; Node 24 from `/opt/homebrew/opt/node@24/bin`; run pnpm as `corepack pnpm`.
- Data shapes `readonly`; pure functions for parsing and decisions; I/O (PDF libraries) behind small injected functions so tests need no mocks.
- Read guaranteed elements with `at()`/`get()` from `#lib/at`, never `!`. `max-statements` is 40 per function.
- Imports use `#lib/...` in `src/routes`; inside `src/lib` follow the neighbouring files (relative imports, as `kvk-pdf.ts` does).
- The attachment holds only what the app uses: never owners, directors, addresses or dates.
- Nothing from a PDF or the attachment is logged or returned as raw text; errors are fixed messages.
- Upload limits stay `MAX_KVK_BYTES` (2 MB) and `MAX_KVK_PAGES` (10).
- Attachment name `valuation.json`; saved file name `<company name> (valuation).pdf`.
- Saving replaces an existing `valuation.json` (never a second copy) and removes signature fields.
- Coverage of `src/lib` stays above the thresholds in `vitest.config.ts` (95/85/95/95).
- Exported signatures must only mention exported types (`pnpm run docs` fails otherwise).

**Format decision taken in this plan (spec lists contents, not encoding):** `valuation` is the Valuation page's query string (what `valuationHref` writes, without `?`), so the case, figures, peers, multiples, region, country set, industry and overrides are all in it. The peer-screen ticks are not in the URL today; PR 3 adds them to the URL, and then they are in the file without a format change.

**Branch:** `client/file-format`, branched from `docs/client-files-spec`, so the spec and this plan ship in PR 1.

**Note for PR 2:** the page must load pdf-lib with a dynamic `import('#lib/client/pdf-write')` only when Save is clicked, so the client pages carry no PDF code until it is needed.

---

### Task 0: Spike on real KvK extracts (blocks Task 2; Task 1 may go ahead)

Every fixture in this plan is a PDF pdf-lib built itself, so the tests cannot show how real KvK extracts behave. The owner provides one signed and one unsigned extract. They stay on this machine: in the scratchpad, never committed, never uploaded, never logged.

**Files:** a throwaway script in the session scratchpad only (for example `<scratchpad>/spike.ts`), run with `node`. Nothing in the repo.

- [ ] **Step 1: For each extract, check and note (yes or no, plus sizes):**
  1. Is `/Encrypt` in the trailer? (`PDFDocument.load` throws `EncryptedPDFError` when it is; pdf-lib 1.17.1 cannot decrypt.)
  2. Does `PDFDocument.load(bytes, { updateMetadata: false })` succeed, and does `getForm().getFields()` list the fields without throwing?
  3. Does the Task 2 write sequence (remove attachment, remove signatures, `attach`, `save`) succeed?
  4. Do `unpdfText` and `parseKvkText` still read name, KvK number and SBI codes from the rewritten file?
  5. Does pdf.js `getAttachments()` on the rewritten file find `valuation.json` with its content? (Spike, 2026-12-07: it lists the name only; the bytes come from `getAttachmentContent(key)`. Task 3 reads them that way.)
  6. Is the rewritten file under `MAX_KVK_BYTES` (2 MB)?
- [ ] **Step 2: Report to the owner.** If 1 is yes or 2–5 fail for either extract, stop: the library or the approach changes, and the spec gets a new decision before Task 2. Delete the script and copies afterwards.

---

### Task 1: The file format (`src/lib/client/file.ts`)

**Files:**
- Create: `src/lib/client/file.ts`
- Test: `src/lib/client/file.test.ts`

**Interfaces:**
- Consumes: `ValuationNav`, `valuationHref` (`src/lib/valuation/nav.ts`); `decodeCase` (`src/lib/valuation/case.ts`); `KvkExtract` (`src/lib/valuation/kvk.ts`).
- Produces:
  - `CLIENT_ATTACHMENT = 'valuation.json'`, `CLIENT_FILE_VERSION = 1`, `MAX_CLIENT_JSON = 16_384`
  - `type IndustryFrom = 'kvk' | 'industries'`
  - `interface ClientFile { readonly version: 1; readonly extract: KvkExtract; readonly valuation: string; readonly industryFrom: IndustryFrom | null }`
  - `type ClientFileRead = { readonly ok: true; readonly file: ClientFile } | { readonly ok: false; readonly error: string }`
  - `serializeClientFile(nav: ValuationNav, industryFrom: IndustryFrom | null): string | null` (null when `nav.case` is null)
  - `parseClientFile(json: string): ClientFileRead`
  - `clientPdfName(name: string): string`
  - `CLIENT_FILE_UNREADABLE`, `CLIENT_FILE_NEWER` (the two messages)

- [ ] **Step 1: Write the failing tests**

```ts
// src/lib/client/file.test.ts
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
	peers: ['MSFT', 'SAP']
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
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `corepack pnpm vitest run src/lib/client/file.test.ts`
Expected: FAIL, "Failed to resolve import './file'".

- [ ] **Step 3: Write the implementation**

```ts
// src/lib/client/file.ts
// The client file (docs/superpowers/specs/2026-12-06-client-files-design.md): `valuation.json`, embedded in the
// client's KvK PDF. It holds the Valuation page's query string (what `valuationHref` writes), so every setting the
// page knows is saved and is checked again by the page's own parser when the file is opened, plus how the client's
// Damodaran industry was chosen. Pure and client-safe.
import { decodeCase } from '../valuation/case';
import type { KvkExtract } from '../valuation/kvk';
import { valuationHref, type ValuationNav } from '../valuation/nav';

export const CLIENT_ATTACHMENT = 'valuation.json';
export const CLIENT_FILE_VERSION = 1;
/** Far above what a client needs (the URL parts are capped at a few thousand characters each). */
export const MAX_CLIENT_JSON = 16_384;

export const CLIENT_FILE_UNREADABLE = "This file's valuation data can't be read.";
export const CLIENT_FILE_NEWER = "This file was saved by a newer version of the app, so its valuation data can't be read.";

/** How the client's Damodaran industry was chosen: suggested from the KvK extract, or picked on /industries. */
export type IndustryFrom = 'kvk' | 'industries';

export interface ClientFile {
	readonly version: 1;
	/** From the `case` in `valuation`, for the summary. */
	readonly extract: KvkExtract;
	/**
	 * The Valuation page's query, without `?`; it always holds a `case`. It comes from a file the user supplies, so it
	 * is untrusted: never put it into a URL or a redirect as it is. Always pass it through `parseValuationNav` with the
	 * real industry and country lists, and build links with `valuationHref`.
	 */
	readonly valuation: string;
	readonly industryFrom: IndustryFrom | null;
}

export type ClientFileRead =
	{ readonly ok: true; readonly file: ClientFile } | { readonly ok: false; readonly error: string };

const APP = 'fetch-valuation-multiples';

/** The JSON for a client, or null outside case mode: a client always starts from a KvK extract. */
export function serializeClientFile(nav: ValuationNav, industryFrom: IndustryFrom | null): string | null {
	if (nav.case === null) return null;
	const valuation = valuationHref(nav).split('?')[1] ?? '';
	return JSON.stringify({ app: APP, version: CLIENT_FILE_VERSION, valuation, industryFrom }, null, '\t');
}

const isRecord = (v: unknown): v is Readonly<Record<string, unknown>> =>
	typeof v === 'object' && v !== null && !Array.isArray(v);

const unreadable: ClientFileRead = { ok: false, error: CLIENT_FILE_UNREADABLE };

function parseJson(json: string): unknown {
	try {
		return JSON.parse(json);
	} catch {
		return undefined;
	}
}

export function parseClientFile(json: string): ClientFileRead {
	if (json.length > MAX_CLIENT_JSON) return unreadable;
	const raw = parseJson(json);
	if (!isRecord(raw) || typeof raw.version !== 'number') return unreadable;
	if (raw.version > CLIENT_FILE_VERSION) return { ok: false, error: CLIENT_FILE_NEWER };
	if (raw.version !== CLIENT_FILE_VERSION || typeof raw.valuation !== 'string') return unreadable;
	const industryFrom = raw.industryFrom;
	if (industryFrom !== null && industryFrom !== 'kvk' && industryFrom !== 'industries') return unreadable;
	const extract = decodeCase(new URLSearchParams(raw.valuation).get('case'));
	if (extract === null) return unreadable;
	return { ok: true, file: { version: CLIENT_FILE_VERSION, extract, valuation: raw.valuation, industryFrom } };
}

const MAX_FILE_NAME = 80;

/** `<company name> (valuation).pdf`, without characters that Windows, macOS or Linux refuse in a file name. */
export function clientPdfName(name: string): string {
	const clean = name
		.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '')
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, MAX_FILE_NAME)
		.trim();
	return `${clean === '' ? 'client' : clean} (valuation).pdf`;
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `corepack pnpm vitest run src/lib/client/file.test.ts`
Expected: PASS. If the round-trip `toEqual(nav)` fails on a default (for example `region` or `multiples`), adjust the test's `nav` so it is a state `parseValuationNav` can produce, not the implementation.

- [ ] **Step 5: Lint and type-check the new files**

Run: `corepack pnpm run check && corepack pnpm run lint:fast`
Expected: 0 errors. `\u0000-\u001f` in a regex may trip `no-control-regex`; if so, add `// eslint-disable-next-line no-control-regex -- file names must not hold control characters` on that line.

- [ ] **Step 6: Commit**

```bash
git add src/lib/client/file.ts src/lib/client/file.test.ts
git commit -m "client: the client file format (valuation.json)"
```

---

### Task 2: Writing the attachment in the browser (`src/lib/client/pdf-write.ts`)

**Files:**
- Modify: `package.json` (add `"pdf-lib": "1.17.1"` to `dependencies`, pinned exactly like `unpdf`)
- Create: `src/lib/client/pdf-write.ts`
- Test: `src/lib/client/pdf-write.test.ts`
- Create: `src/lib/client/testing/pdf.ts` (fixture builders shared with Task 3; add `'src/lib/client/testing/**'` to `coverage.exclude` in `vitest.config.ts`, like `src/lib/server/testing/**`)

**Interfaces:**
- Consumes: `CLIENT_ATTACHMENT` (Task 1).
- Produces:
  - `type PdfWrite = { readonly ok: true; readonly bytes: Uint8Array } | { readonly ok: false; readonly error: string }`
  - `writeClientPdf(pdf: Uint8Array, json: string, now: Date): Promise<PdfWrite>`
  - Test helpers: `textPdf(lines: readonly string[]): Promise<Uint8Array>`, `signedPdf(lines: readonly string[]): Promise<Uint8Array>`, `attachments(pdf: Uint8Array): Promise<readonly string[]>`, `signatureFieldCount(pdf: Uint8Array): Promise<number>`

pdf-lib was last released in 2022 but is stable, has four small dependencies and no network access; the maintained fork `@cantoo/pdf-lib` pulls in an HTML parser and a colour library this app does not need. It runs only in the analyst's browser on their own file. Record this in ADR-017 (PR 2).

- [ ] **Step 1: Add the dependency**

Run: `corepack pnpm add pdf-lib@1.17.1 --save-exact`
Expected: `package.json` gets `"pdf-lib": "1.17.1"`; `pnpm-lock.yaml` changes only for pdf-lib and its dependencies (`git diff --stat`).

- [ ] **Step 2: Write the fixture builders**

```ts
// src/lib/client/testing/pdf.ts
// Small PDFs for tests, built with pdf-lib: never a real KvK extract.
import {
	PDFArray,
	PDFDict,
	PDFDocument,
	PDFHexString,
	PDFName,
	PDFRawStream,
	PDFSignature,
	PDFString,
	StandardFonts
} from 'pdf-lib';

/** One page with a line of text per entry, so pdf.js can read the text back. */
export async function textPdf(lines: readonly string[]): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	const page = doc.addPage([612, 792]);
	lines.forEach((line, i) => page.drawText(line, { x: 72, y: 760 - i * 14, size: 11, font }));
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
```

- [ ] **Step 3: Write the failing tests**

```ts
// src/lib/client/pdf-write.test.ts
import { describe, expect, it } from 'vitest';
import { CLIENT_ATTACHMENT } from './file';
import { writeClientPdf } from './pdf-write';
import { attachments, embeddedFileStreams, signatureFieldCount, signedPdf, textPdf } from './testing/pdf';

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
		// and the first save's data is gone from the file, not only from the attachment list
		expect(await embeddedFileStreams(second.bytes)).toBe(1);
		expect(new TextDecoder('latin1').decode(second.bytes)).not.toContain('"n":1');
	});

	it('removes signature fields, so viewers do not report a broken signature', async () => {
		const signed = await signedPdf(['x']);
		expect(await signatureFieldCount(signed)).toBe(1);
		const out = await writeClientPdf(signed, '{}', now);
		if (!out.ok) throw new Error('save failed');
		expect(await signatureFieldCount(out.bytes)).toBe(0);
	});

	it('refuses something that is not a PDF with a fixed message', async () => {
		const out = await writeClientPdf(new TextEncoder().encode('hello'), '{}', now);
		expect(out).toEqual({ ok: false, error: "That PDF can't be saved with the client's data." });
	});
});
```

- [ ] **Step 4: Run the tests to verify they fail**

Run: `corepack pnpm vitest run src/lib/client/pdf-write.test.ts`
Expected: FAIL, "Failed to resolve import './pdf-write'".

- [ ] **Step 5: Write the implementation**

```ts
// src/lib/client/pdf-write.ts
// Saves a client (docs/superpowers/specs/2026-12-06-client-files-design.md): the KvK PDF with `valuation.json`
// embedded, written in the browser so the PDF does not go back to the server. Rewriting the file breaks any digital
// signature, so signature fields are removed and viewers do not warn about it; the analyst keeps the original.
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRef, PDFSignature } from 'pdf-lib';
import { CLIENT_ATTACHMENT } from './file';

export type PdfWrite = { readonly ok: true; readonly bytes: Uint8Array } | { readonly ok: false; readonly error: string };

const CANNOT_SAVE = "That PDF can't be saved with the client's data.";

const nameText = (value: unknown): string | null =>
	typeof value === 'object' && value !== null && 'decodeText' in value && typeof value.decodeText === 'function'
		? String((value as { decodeText(): unknown }).decodeText())
		: null;

/** Deletes an indirect object, so `save` no longer writes it (pdf-lib writes every registered object). */
const drop = (doc: PDFDocument, ref: unknown): void => {
	if (ref instanceof PDFRef) doc.context.delete(ref);
};

/**
 * Drops every earlier `valuation.json` from the document's attachment list (a flat name tree, as pdf-lib writes),
 * together with its file specification and data stream, so older data does not stay inside the file.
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
		drop(doc, specRef);
		list.remove(i + 1);
		list.remove(i);
	}
}

function removeSignatures(doc: PDFDocument): void {
	const form = doc.getForm();
	for (const field of form.getFields()) {
		if (!(field instanceof PDFSignature)) continue;
		// the signature value (/V) holds the signer's certificate data; it goes with the field
		drop(doc, field.acroField.dict.get(PDFName.of('V')));
		form.removeField(field);
	}
	const acroForm = doc.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict);
	acroForm?.delete(PDFName.of('SigFlags'));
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
		return { ok: true, bytes: await doc.save() };
	} catch {
		return { ok: false, error: CANNOT_SAVE };
	}
}
```

- [ ] **Step 6: Run the tests to verify they pass**

Run: `corepack pnpm vitest run src/lib/client/pdf-write.test.ts`
Expected: PASS. If `form.removeField` throws for a signature field built by `signedPdf`, remove it low-level instead: filter the field's ref out of `AcroForm.Fields` and out of each page's `Annots`, then rerun. If `embeddedFileStreams` is 2, an old stream is still registered: find which ref `removeAttachment` misses (the filespec may hold the stream under `EF/UF` too) and drop it. Do not weaken the tests.

- [ ] **Step 7: Lint, type-check, commit**

Run: `corepack pnpm run check && corepack pnpm run lint:fast`
Expected: 0 errors.

```bash
git add package.json pnpm-lock.yaml vitest.config.ts src/lib/client/pdf-write.ts src/lib/client/pdf-write.test.ts src/lib/client/testing/pdf.ts
git commit -m "client: write valuation.json into the KvK PDF (pdf-lib)"
```

---

### Task 3: Reading a client PDF on the server (`src/lib/server/client-pdf.ts`)

**Files:**
- Modify: `src/lib/server/kvk-pdf.ts` (export the upload check it already does)
- Create: `src/lib/server/client-pdf.ts`
- Test: `src/lib/server/client-pdf.test.ts`

**Interfaces:**
- Consumes: `readKvkPdf`, `PdfText`, `unpdfText` (`kvk-pdf.ts`); `CLIENT_ATTACHMENT`, `MAX_CLIENT_JSON`, `parseClientFile`, `ClientFile` (Task 1); `writeClientPdf` and `textPdf` (Task 2, tests only).
- Produces:
  - `checkKvkUpload(bytes: Uint8Array): string | null` in `kvk-pdf.ts` (the size and `%PDF-` checks, as `readKvkPdf` does now; `readKvkPdf` calls it)
  - `type PdfAttachment = (bytes: Uint8Array, name: string) => Promise<Uint8Array | null>`
  - `unpdfAttachment: PdfAttachment`
  - `type ClientOpen = { readonly ok: true; readonly kind: 'saved'; readonly file: ClientFile } | { readonly ok: true; readonly kind: 'new'; readonly extract: KvkExtract; readonly dataError?: string } | { readonly ok: false; readonly error: string }`
  - `openClientPdf(bytes: Uint8Array, deps?: { readonly attachment?: PdfAttachment; readonly text?: PdfText }): Promise<ClientOpen>`

- [ ] **Step 1: Write the failing tests**

```ts
// src/lib/server/client-pdf.test.ts
import { describe, expect, it } from 'vitest';
import { CLIENT_FILE_UNREADABLE, serializeClientFile } from '../client/file';
import { writeClientPdf } from '../client/pdf-write';
import { textPdf } from '../client/testing/pdf';
import { parseValuationNav } from '../valuation/nav';
import { openClientPdf, unpdfAttachment, type PdfAttachment } from './client-pdf';
import { MAX_KVK_BYTES, type PdfText } from './kvk-pdf';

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
```

The `EXTRACT_LINES` must be text `parseKvkText` accepts. Before running, check them against `src/lib/valuation/kvk.test.ts` and copy a passing sample's lines if these differ from its expectations.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `corepack pnpm vitest run src/lib/server/client-pdf.test.ts`
Expected: FAIL, "Failed to resolve import './client-pdf'".

- [ ] **Step 3: Export the upload check from `kvk-pdf.ts`**

In `src/lib/server/kvk-pdf.ts`, replace the first two lines of `readKvkPdf`'s body with a call to a new exported function:

```ts
/** The size and file-type checks done before a PDF is parsed at all; a message, or null when it may be read. */
export function checkKvkUpload(bytes: Uint8Array): string | null {
	if (bytes.length > MAX_KVK_BYTES) return 'That file is too large for a KvK extract.';
	if (!isPdf(bytes)) return 'Upload the KvK extract as a PDF.';
	return null;
}
```

and at the top of `readKvkPdf`:

```ts
	const refused = checkKvkUpload(bytes);
	if (refused !== null) return { ok: false, error: refused };
```

Run: `corepack pnpm vitest run src/lib/server/kvk-pdf.test.ts`
Expected: PASS (unchanged behaviour).

- [ ] **Step 4: Write the implementation**

```ts
// src/lib/server/client-pdf.ts
// Opens a client PDF (docs/superpowers/specs/2026-12-06-client-files-design.md) once, in memory: a saved client
// comes back from its `valuation.json` attachment; a plain KvK extract starts a new client through `readKvkPdf`.
// Nothing is stored, logged or returned from the file except what `parseClientFile` and `parseKvkText` keep.
import { CLIENT_ATTACHMENT, MAX_CLIENT_JSON, parseClientFile, type ClientFile } from '../client/file';
import type { KvkExtract } from '../valuation/kvk';
import { checkKvkUpload, readKvkPdf, unpdfText, type PdfText } from './kvk-pdf';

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
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `corepack pnpm vitest run src/lib/server/client-pdf.test.ts src/lib/server/kvk-pdf.test.ts`
Expected: PASS. If pdf.js returns attachments keyed differently or with `content` undefined, log nothing; inspect with a temporary `expect(all).toBe(...)` in a scratch test, fix `unpdfAttachment`, and remove the scratch test.

- [ ] **Step 6: Commit**

```bash
git add src/lib/server/kvk-pdf.ts src/lib/server/client-pdf.ts src/lib/server/client-pdf.test.ts
git commit -m "client: open a client PDF on the server (saved data or a new client)"
```

---

### Task 4: Full checks and the pull request

**Files:**
- Modify: `docs/superpowers/specs/2026-12-06-client-files-design.md` (one paragraph under "The client file": the format decision from this plan's header)

- [ ] **Step 1: Record the format decision in the spec**

Add under "The client file", after the list:

```markdown
Encoding (decided in PR 1): `valuation` is the Valuation page's query string, as `valuationHref` writes it, so the page's own parser checks it again when a file is opened; the extract is the `case` inside it. The peer-screen ticks join once PR 3 puts them in the URL.
```

- [ ] **Step 2: Run every check CI runs**

```bash
export PATH=/opt/homebrew/opt/node@24/bin:$PATH
corepack pnpm install --frozen-lockfile
corepack pnpm run check:ts-only
corepack pnpm run check
corepack pnpm run lint
corepack pnpm run format:check
corepack pnpm run test:coverage
corepack pnpm run docs
```

Expected: every command exits 0; coverage at or above 95/85/95/95; `docs` has no warnings (if it warns about an unexported type in an exported signature, export the type).

- [ ] **Step 3: Commit and open the PR**

```bash
git add docs/superpowers/specs/2026-12-06-client-files-design.md
git commit -m "docs: record the client file encoding"
git push -u origin client/file-format
gh pr create --title "client: the client file format and reading/writing it in the KvK PDF" --body-file <scratchpad>/pr-body.md
```

`pr-body.md` holds: "Part 1 of 4 of `docs/superpowers/specs/2026-12-06-client-files-design.md` (spec and plan included). No UI."; one bullet per new module (`client/file.ts`, `client/pdf-write.ts`, `server/client-pdf.ts`) and the pdf-lib choice; the Task 0 spike result in one line (no file names or company details); the Step 2 commands with their results; and the attribution line the session requires.

Do not merge: the owner approves each PR.
