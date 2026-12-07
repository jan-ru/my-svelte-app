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
export const CLIENT_FILE_NEWER =
	"This file was saved by a newer version of the app, so its valuation data can't be read.";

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

/**
 * The JSON for a client, or null outside case mode (a client always starts from a KvK extract) or when it would be
 * over `MAX_CLIENT_JSON`, which `parseClientFile` refuses.
 */
export function serializeClientFile(nav: ValuationNav, industryFrom: IndustryFrom | null): string | null {
	if (nav.case === null) return null;
	const valuation = valuationHref(nav).split('?')[1] ?? '';
	const json = JSON.stringify({ app: APP, version: CLIENT_FILE_VERSION, valuation, industryFrom }, null, '\t');
	return json.length > MAX_CLIENT_JSON ? null : json;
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
		// eslint-disable-next-line no-control-regex -- file names must not hold control characters
		.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '')
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, MAX_FILE_NAME)
		.trim();
	return `${clean === '' ? 'client' : clean} (valuation).pdf`;
}
