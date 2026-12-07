// src/lib/client/save.ts
// Save client (docs/superpowers/specs/2026-12-06-client-files-design.md): the decisions of the Save button, with the
// PDF writer passed in, so the page loads pdf-lib only when Save is clicked and tests use the real writer.
import type { ValuationNav } from '../valuation/nav';
import { clientPdfName, serializeClientFile, type IndustryFrom } from './file';
import type { PdfWrite } from './pdf-write';

export type ClientPdfWriter = (pdf: Uint8Array, json: string, now: Date) => Promise<PdfWrite>;

export type ClientSave =
	| { readonly ok: true; readonly bytes: Uint8Array; readonly name: string }
	| { readonly ok: false; readonly error: string };

export const NOTHING_TO_SAVE = 'Open a client before saving.';
export const TOO_MUCH_TO_SAVE = "This client's settings are too large to save.";

/** The client's PDF with its settings inside, and the name to download it as; or a message. */
export async function saveClient(
	pdf: Uint8Array,
	nav: ValuationNav,
	from: IndustryFrom | null,
	now: Date,
	write: ClientPdfWriter
): Promise<ClientSave> {
	if (!nav.case) return { ok: false, error: NOTHING_TO_SAVE };
	const json = serializeClientFile(nav, from);
	if (json === null) return { ok: false, error: TOO_MUCH_TO_SAVE };
	const written = await write(pdf, json, now);
	return written.ok ? { ok: true, bytes: written.bytes, name: clientPdfName(nav.case.name) } : written;
}
