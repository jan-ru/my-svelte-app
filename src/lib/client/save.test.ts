import { describe, expect, it } from 'vitest';
import { parseValuationNav } from '../valuation/nav';
import type { KvkExtract } from '../valuation/kvk';
import { CLIENT_ATTACHMENT, parseClientFile } from './file';
import { writeClientPdf } from './pdf-write';
import { NOTHING_TO_SAVE, TOO_MUCH_TO_SAVE, saveClient, type ClientPdfWriter } from './save';
import { attachments, textPdf } from './testing/pdf';

const extract: KvkExtract = {
	name: 'Voorbeeld B.V.',
	kvk: '12345678',
	activities: [{ code: '6201', title: 'Software', main: true }]
};
const nav = { ...parseValuationNav(new URLSearchParams()), case: extract };
const now = new Date('2026-12-07T10:00:00Z');

describe('saveClient', () => {
	it('writes the client into the PDF and names the download', async () => {
		const saved = await saveClient(await textPdf(['x']), nav, 'kvk', now, writeClientPdf);
		expect(saved).toMatchObject({ ok: true, name: 'Voorbeeld B.V. (valuation).pdf' });
		if (!saved.ok) return;
		expect(await attachments(saved.bytes)).toEqual([CLIENT_ATTACHMENT]);
	});

	it('refuses without a client, before touching the PDF', async () => {
		let called = false;
		const write: ClientPdfWriter = async () => {
			called = true;
			return { ok: false, error: 'x' };
		};
		expect(await saveClient(new Uint8Array(), { ...nav, case: null }, null, now, write)).toEqual({
			ok: false,
			error: NOTHING_TO_SAVE
		});
		expect(called).toBe(false);
	});

	it('refuses settings too large for the file format', async () => {
		const huge = { ...nav, why: 'x'.repeat(20_000) };
		expect(await saveClient(new Uint8Array(), huge, null, now, writeClientPdf)).toEqual({
			ok: false,
			error: TOO_MUCH_TO_SAVE
		});
	});

	it("passes on the writer's fixed message", async () => {
		const write: ClientPdfWriter = async () => ({ ok: false, error: 'That PDF could not be saved.' });
		expect(await saveClient(new Uint8Array(), nav, null, now, write)).toEqual({
			ok: false,
			error: 'That PDF could not be saved.'
		});
	});

	it('writes data the server can read back', async () => {
		let json = '';
		const write: ClientPdfWriter = async (pdf, text) => {
			json = text;
			return { ok: true, bytes: pdf };
		};
		await saveClient(new Uint8Array(), nav, 'industries', now, write);
		expect(parseClientFile(json)).toMatchObject({ ok: true, file: { extract, industryFrom: 'industries' } });
	});
});
