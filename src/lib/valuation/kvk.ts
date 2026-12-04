// src/lib/valuation/kvk.ts
// Reads what case mode needs from the text of a KvK extract (uittreksel Handelsregister, #203): the company's name,
// its KvK number and its SBI activities. Nothing else is taken: the extract also names owners and directors, which
// are personal data and are never read into a value. Pure, so the parser is tested on text alone; the PDF is read
// in `server/kvk-pdf.ts`.

/** One activity on the extract: the SBI code as printed (digits only), its description, and whether it is the main one. */
export interface KvkActivity {
	readonly code: string;
	readonly title: string;
	readonly main: boolean;
}

export interface KvkExtract {
	readonly name: string;
	/** Eight digits. */
	readonly kvk: string;
	/** The main activity first. */
	readonly activities: readonly KvkActivity[];
}

export const MAX_ACTIVITIES = 10;
export const MAX_KVK_NAME = 80;
export const MAX_ACTIVITY_TITLE = 160;

export type KvkRead =
	{ readonly ok: true; readonly extract: KvkExtract } | { readonly ok: false; readonly error: string };

const KVK_NUMBER =
	/(?:kvk[\s-]*(?:nummer|number|nr\.?)|chamber of commerce number|cci number|registration number)\s*:?\s*(\d{4}\s?\d{4})\b/i;

/** Labels of the company's name, best first: the legal name, then the trade name, then a plain "Naam". */
const NAME_LABELS: readonly RegExp[] = [
	/^\s*(?:statutaire naam|legal name|naam rechtspersoon)\s*:?\s*(.*)$/im,
	/^\s*(?:handelsnaam|handelsnamen|trade names?|naam onderneming|company name)\s*:?\s*(.*)$/im,
	// case-sensitive, and not followed by a lower-case letter, so "Naamloze vennootschap" is not read as a label (the
	// PDF's text can run a label into its value: "NaamVoorbeeld B.V.")
	/^\s*(?:Naam|NAAM|Name|NAME)(?![a-z])\s*:?\s*(.*)$/m
];

/** Where the extract starts on people (owners, directors, partners, proxy holders), in Dutch and English. */
const PEOPLE =
	/^\s*(?:eigenaar|eigenaren|bestuurder|bestuurders|functionaris|functionarissen|vennoot|vennoten|gevolmachtigde|aandeelhouder|owner|owners|director|directors|officials?|partners?|authorised representatives?|shareholders?)\b/im;

/** "SBI-code: 62010 - Ontwikkelen ...", also "SBI code 62.01.0 – ..." and the English extract's "SBI code". */
const ACTIVITY = /SBI[\s-]*code\s*:?\s*(\d{2}(?:[.\s]?\d){2,3})\s*[-–—:]?\s*([^\n]*)/gi;
const MAIN_MARK = /\(?\s*(?:hoofdactiviteit|main activity)\s*\)?/i;

const clean = (text: string, max: number): string =>
	text
		.replace(/\s+/g, ' ')
		.trim()
		.replace(/^[:\-–—\s]+/, '')
		.slice(0, max)
		.trim();

/** The value of a label: the rest of its line, or the next line when the label stands alone. */
function labelled(text: string, label: RegExp): string | null {
	const match = label.exec(text);
	if (!match) return null;
	const sameLine = clean(match[1] ?? '', MAX_KVK_NAME);
	if (sameLine !== '') return sameLine;
	const after = text.slice(match.index + match[0].length).replace(/^\r?\n/, '');
	const next = clean(after.split(/\r?\n/)[0] ?? '', MAX_KVK_NAME);
	return next === '' ? null : next;
}

function readActivities(text: string): KvkActivity[] {
	const found = [...text.matchAll(ACTIVITY)].map((m) => {
		const rest = m[2] ?? '';
		return {
			code: (m[1] ?? '').replace(/\D/g, ''),
			title: clean(rest.replace(MAIN_MARK, ' ').split(/SBI[\s-]*code/i)[0] ?? '', MAX_ACTIVITY_TITLE),
			marked: MAIN_MARK.test(rest)
		};
	});
	const unique = found.filter((a, i) => found.findIndex((b) => b.code === a.code) === i).slice(0, MAX_ACTIVITIES);
	// the extract marks the main activity, or else lists it first
	const mainAt = Math.max(
		unique.findIndex((a) => a.marked),
		0
	);
	const ordered = [...unique.slice(mainAt, mainAt + 1), ...unique.filter((_, i) => i !== mainAt)];
	return ordered.map((a, i) => ({ code: a.code, title: a.title, main: i === 0 }));
}

/** The case fields from an extract's text, or why they could not be read. */
export function parseKvkText(text: string): KvkRead {
	const kvk = KVK_NUMBER.exec(text)?.[1]?.replace(/\s/g, '') ?? null;
	const activities = readActivities(text);
	if (kvk === null && activities.length === 0) {
		return { ok: false, error: 'That does not look like a KvK extract: no KvK number or SBI code was found.' };
	}
	if (kvk === null) return { ok: false, error: 'No KvK number was found on the extract.' };
	if (activities.length === 0) return { ok: false, error: 'No SBI code was found on the extract.' };
	// names are looked for only before the first section about people, so a director's or owner's name is never read
	const business = text.split(PEOPLE)[0] ?? text;
	const name = NAME_LABELS.map((label) => labelled(business, label)).find((n) => n !== null) ?? `KvK ${kvk}`;
	return { ok: true, extract: { name, kvk, activities } };
}
