// src/lib/valuation/case.ts
// Case mode (#203) keeps a case in the URL like the rest of the valuation page, so nothing is stored and a bookmark
// reopens it: `case` holds what was read from the KvK extract (name, KvK number, activities), `sbi` the SBI 2025
// classes the analyst includes, and `why` the reason for a sector other than the suggested one. Pure and
// client-safe; the mapping to sectors is in `case-view.ts`.
import { fromBase64Url, toBase64Url } from './company';
import { MAX_ACTIVITIES, MAX_ACTIVITY_TITLE, MAX_KVK_NAME, type KvkActivity, type KvkExtract } from './kvk';

/** A URL stays well inside what browsers and Vercel accept. */
export const MAX_CASE_ENCODED = 3000;
export const MAX_REASON = 200;
/** SBI 2025 classes a case can include. */
export const MAX_SBI = 10;

type Packed = [name: string, kvk: string, activities: [code: string, title: string, main: 0 | 1][]];

export function encodeCase(extract: KvkExtract): string {
	const packed: Packed = [extract.name, extract.kvk, extract.activities.map((a) => [a.code, a.title, a.main ? 1 : 0])];
	return toBase64Url(JSON.stringify(packed));
}

const KVK = /^\d{8}$/;
const CODE = /^\d{4,6}$/;

function decodeActivity(raw: unknown): KvkActivity | null {
	if (!Array.isArray(raw) || raw.length !== 3) return null;
	const [code, title, main] = raw as unknown[];
	if (typeof code !== 'string' || !CODE.test(code)) return null;
	if (typeof title !== 'string' || title.length > MAX_ACTIVITY_TITLE || (main !== 0 && main !== 1)) return null;
	return { code, title, main: main === 1 };
}

/** The case in a `case` value, or null when it is missing, too long or not exactly what `encodeCase` writes. */
export function decodeCase(raw: string | null): KvkExtract | null {
	if (!raw || raw.length > MAX_CASE_ENCODED) return null;
	const json = fromBase64Url(raw);
	if (json === null) return null;
	let packed: unknown;
	try {
		packed = JSON.parse(json);
	} catch {
		return null;
	}
	if (!Array.isArray(packed) || packed.length !== 3) return null;
	const [name, kvk, activities] = packed as unknown[];
	if (typeof name !== 'string' || name.trim() === '' || name.length > MAX_KVK_NAME) return null;
	if (typeof kvk !== 'string' || !KVK.test(kvk)) return null;
	if (!Array.isArray(activities) || activities.length === 0 || activities.length > MAX_ACTIVITIES) return null;
	const decoded = activities.map(decodeActivity).filter((a) => a !== null);
	if (decoded.length !== activities.length || decoded.filter((a) => a.main).length !== 1) return null;
	return { name, kvk, activities: decoded };
}

/** The included SBI 2025 classes: four digits each, in the order given, without repeats. */
export const readSbi = (values: readonly string[]): readonly string[] =>
	[...new Set(values.map((v) => v.replace(/\D/g, '')).filter((v) => /^\d{4}$/.test(v)))].slice(0, MAX_SBI);

/** The reason, on one line and capped. */
export const readReason = (raw: string | null): string => (raw ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_REASON);
