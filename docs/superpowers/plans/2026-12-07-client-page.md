# Client page (PR 2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A private Client page at `/financials/client` that opens a KvK extract or a saved client PDF, shows the client's settings, and saves them into the PDF as a download.

**Architecture:** The client lives in the page address, as the Valuation page's query string plus `from` (how the industry was chosen); the server reads an upload once with `openClientPdf` (PR 1) and redirects to that address. Save runs in the browser: it loads pdf-lib only when clicked (`import('#lib/client/pdf-write')`), writes `valuation.json` into the PDF the tab opened (kept in memory) or into a PDF the user picks, and downloads `<name> (valuation).pdf`. Session storage and carrying the client across pages are PR 3.

**Tech Stack:** SvelteKit 3, Svelte 5 runes, TypeScript, Vitest, Playwright; pdf-lib 1.17.1 and unpdf 2.2.3 (both already in the repo from PR 1).

**Spec:** `docs/superpowers/specs/2026-12-06-client-files-design.md` (PR 2 in "Order of work": open, summary, save; access, logging, ADR-017).

## Global Constraints

- TypeScript only; Node 24 from `/opt/homebrew/opt/node@24/bin`; run pnpm as `corepack pnpm`.
- Data shapes `readonly`; pure functions for decisions; I/O at the edge (route files, the Save handler). `at()`/`get()` from `#lib/at`, never `!`. `max-statements` 40.
- Imports: `#lib/...` in `src/routes` and components; relative inside `src/lib`.
- `/financials/client` is behind login and page access (`ACCESS_PAGES`, `RETURN_PATHS`), `cache-control: private, no-store`, like /financials.
- Upload limits as now: `MAX_KVK_BYTES` (2 MB) and `MAX_KVK_PAGES` (10); the request-size guard runs before `formData()`.
- Logging: one event `client_opened` with only `saved` (boolean). Never a company name, KvK number, ticker, file name or upstream text. Errors to the visitor are fixed messages.
- pdf-lib is loaded only by a dynamic `import('#lib/client/pdf-write')` inside the Save handler; no static import of `pdf-write` anywhere in `src/routes` or components.
- Clients come from unsigned extracts only for now (decided 2026-12-07); a signed extract is not a precondition.
- Saved file name: `clientPdfName(name)` (gives `<name> (valuation).pdf`). Attachment name `valuation.json`.
- Run `svelte-autofixer` (Svelte MCP) on every `.svelte` file written, until it reports nothing.
- Coverage of `src/lib` stays above `vitest.config.ts` thresholds (95/85/95/95). `pnpm run docs` must not warn.
- Not in this PR: session storage, links carrying the client to other pages, "not saved yet" mark (needs session storage), Use for client, top-bar navigation.

**Branch:** `client/client-page`, branched from `client/file-format` (PR #251). If #251 has merged when the PR opens, rebase onto `main` and target `main`; otherwise open it with base `client/file-format`.

**Decisions taken in this plan (the spec leaves them open):**
- The client page's address is `/financials/client?<valuation query>&from=kvk|industries`. A refused upload keeps the current client (the form posts to `?/open&<same query>`).
- A file whose saved data can't be read returns the spec's message with a link "Start fresh from the extract" (a new client from the same extract), instead of opening it silently.
- The summary has one link, "Change these on the Valuation page", rather than one per row: the Valuation page holds every setting on one screen.
- The Open form uses `use:enhance` so the tab keeps the opened `File` in memory (`client/opened.ts`) for Save; without JavaScript the form still works and Save asks for the PDF.

---

### Task 1: Start a case once, and the client address helpers

**Files:**
- Modify: `src/lib/valuation/case-view.ts` (add `startCase`)
- Modify: `src/routes/financials/valuation/+page.server.ts` (the `kvk` action uses `startCase`)
- Create: `src/lib/client/view.ts`
- Test: `src/lib/valuation/case-view.test.ts` (add), `src/lib/client/view.test.ts` (new)

**Interfaces:**
- Consumes: `caseView`, `defaultSbi` (`case-view.ts`); `ValuationNav`, `valuationHref`, `parseValuationNav` (`valuation/nav.ts`); `decodeCase`, `encodeCase` (`valuation/case.ts`); `IndustryFrom` (`client/file.ts`).
- Produces:
  - `startCase(data: Crosswalk, extract: KvkExtract, nav: ValuationNav): ValuationNav`
  - `CLIENT_PATH = '/financials/client'`
  - `clientHref(nav: ValuationNav, from: IndustryFrom | null): string`
  - `openAction(nav: ValuationNav, from: IndustryFrom | null): string`
  - `parseIndustryFrom(raw: string | null): IndustryFrom | null`
  - `caseKvkOf(location: string): string | null`
  - `INDUSTRY_FROM_LABEL: Readonly<Record<IndustryFrom, string>>`

- [ ] **Step 1: Write the failing tests**

Append to `src/lib/valuation/case-view.test.ts` (add the imports it lacks: `startCase` from `./case-view`, `parseValuationNav` from `./nav`; reuse the file's crosswalk fixture and an extract it already defines if there is one, else the one below):

```ts
describe('startCase', () => {
	const extract: KvkExtract = {
		name: 'Voorbeeld Software B.V.',
		kvk: '12345678',
		activities: [{ code: '62010', title: 'Ontwikkelen, produceren en uitgeven van software', main: true }]
	};

	it('starts from the main activity, its suggested sector and Europe, and drops the ticker', () => {
		const base = { ...parseValuationNav(new URLSearchParams('symbol=AAPL&peer=MSFT')), why: 'old' };
		const nav = startCase(data, extract, base);
		expect(nav).toMatchObject({
			symbol: '',
			region: 'europe',
			case: extract,
			sbi: defaultSbi(data, extract),
			why: '',
			industry: caseView(data, extract, { sbi: null, industry: null, why: '' }).suggested,
			peers: ['MSFT']
		});
	});
});
```

(`data` is the test file's typed crosswalk; if it is named differently, use that name.)

Create `src/lib/client/view.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { parseValuationNav, valuationHref } from '../valuation/nav';
import type { KvkExtract } from '../valuation/kvk';
import { CLIENT_PATH, caseKvkOf, clientHref, openAction, parseIndustryFrom } from './view';

const extract: KvkExtract = {
	name: 'Voorbeeld B.V.',
	kvk: '12345678',
	activities: [{ code: '6201', title: 'Software', main: true }]
};
const nav = { ...parseValuationNav(new URLSearchParams()), case: extract, industry: 'Software (System & Application)' };
const query = valuationHref(nav).split('?')[1] ?? '';

describe('clientHref', () => {
	it('is the Valuation query on the client path, with how the industry was chosen', () => {
		expect(clientHref(nav, 'kvk')).toBe(`${CLIENT_PATH}?${query}&from=kvk`);
		expect(clientHref(nav, null)).toBe(`${CLIENT_PATH}?${query}`);
	});

	it('round-trips through parseValuationNav', () => {
		const url = new URL(clientHref(nav, 'industries'), 'http://x.test');
		expect(parseValuationNav(url.searchParams, ['Software (System & Application)'])).toEqual(nav);
		expect(parseIndustryFrom(url.searchParams.get('from'))).toBe('industries');
	});
});

describe('openAction', () => {
	it('posts to the open action and keeps the current client', () => {
		expect(openAction(nav, 'kvk')).toBe(`?/open&${query}&from=kvk`);
	});
});

describe('parseIndustryFrom', () => {
	it('accepts only the two known values', () => {
		expect(parseIndustryFrom('kvk')).toBe('kvk');
		expect(parseIndustryFrom('industries')).toBe('industries');
		expect(parseIndustryFrom('other')).toBeNull();
		expect(parseIndustryFrom(null)).toBeNull();
	});
});

describe('caseKvkOf', () => {
	it('reads the KvK number of the case in a redirect location', () => {
		expect(caseKvkOf(clientHref(nav, 'kvk'))).toBe('12345678');
	});

	it('is null without a readable case', () => {
		expect(caseKvkOf('/financials/client')).toBeNull();
		expect(caseKvkOf('/financials/client?case=broken')).toBeNull();
	});
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `corepack pnpm vitest run src/lib/client/view.test.ts src/lib/valuation/case-view.test.ts`
Expected: FAIL: `./view` cannot be resolved; `startCase` is not exported.

- [ ] **Step 3: Implement `startCase`**

In `src/lib/valuation/case-view.ts` add `import type { ValuationNav } from './nav';` and, after `caseView`:

```ts
/**
 * A new case from an uploaded extract (#203): the main activity's classes, the sector they suggest and Damodaran's
 * European figures (a KvK extract is a Dutch business). The rest of `nav` is kept; a ticker is dropped.
 */
export function startCase(data: Crosswalk, extract: KvkExtract, nav: ValuationNav): ValuationNav {
	const suggested = caseView(data, extract, { sbi: null, industry: null, why: '' }).suggested;
	return {
		...nav,
		symbol: '',
		region: 'europe',
		case: extract,
		sbi: defaultSbi(data, extract),
		why: '',
		industry: suggested
	};
}
```

In `src/routes/financials/valuation/+page.server.ts`, the `kvk` action's end becomes (import `startCase` from `#lib/valuation/case-view`; drop the now unused `defaultSbi` import if nothing else uses it):

```ts
		const nav = parseValuationNav(url.searchParams, [], companyData.countries);
		redirect(303, valuationHref(startCase(crosswalkData, result.extract, nav)));
```

and remove the `const view = caseView(...)` line above it if `view` is no longer used there.

- [ ] **Step 4: Implement `src/lib/client/view.ts`**

```ts
// src/lib/client/view.ts
// The Client page's address (docs/superpowers/specs/2026-12-06-client-files-design.md): the open client is the
// Valuation page's query string plus `from`, how its Damodaran industry was chosen. Pure.
import { decodeCase } from '../valuation/case';
import { valuationHref, type ValuationNav } from '../valuation/nav';
import type { IndustryFrom } from './file';

export const CLIENT_PATH = '/financials/client';

/** How the industry was chosen, as the summary says it. */
export const INDUSTRY_FROM_LABEL: Readonly<Record<IndustryFrom, string>> = {
	kvk: 'suggested from the KvK activities',
	industries: 'picked on Industries'
};

const clientQuery = (nav: ValuationNav, from: IndustryFrom | null): string => {
	const query = valuationHref(nav).split('?')[1] ?? '';
	return from ? `${query}&from=${from}` : query;
};

/** The Client page with this client open. */
export const clientHref = (nav: ValuationNav, from: IndustryFrom | null): string =>
	`${CLIENT_PATH}?${clientQuery(nav, from)}`;

/** The Open form's action: a refused upload comes back to the same client. */
export const openAction = (nav: ValuationNav, from: IndustryFrom | null): string =>
	`?/open&${clientQuery(nav, from)}`;

export const parseIndustryFrom = (raw: string | null): IndustryFrom | null =>
	raw === 'kvk' || raw === 'industries' ? raw : null;

/** The KvK number of the case in an address (the Open action's redirect), or null when it has none. */
export function caseKvkOf(location: string): string | null {
	const url = new URL(location, 'http://client.invalid');
	return decodeCase(url.searchParams.get('case'))?.kvk ?? null;
}
```

- [ ] **Step 5: Run the tests**

Run: `corepack pnpm vitest run src/lib/client/view.test.ts src/lib/valuation/case-view.test.ts src/routes/financials/valuation/case.server.test.ts`
Expected: PASS (the KvK action's existing tests show its behaviour is unchanged).

- [ ] **Step 6: Commit**

```bash
git add src/lib/valuation/case-view.ts src/lib/valuation/case-view.test.ts src/lib/client/view.ts src/lib/client/view.test.ts src/routes/financials/valuation/+page.server.ts
git commit -m "client: the client page address, and startCase shared with the KvK action"
```

---

### Task 2: Save in the browser (pure part) and the opened PDF in memory

**Files:**
- Create: `src/lib/client/save.ts`, `src/lib/client/opened.ts`
- Test: `src/lib/client/save.test.ts`, `src/lib/client/opened.test.ts`

**Interfaces:**
- Consumes: `serializeClientFile`, `clientPdfName`, `IndustryFrom` (`client/file.ts`); `PdfWrite`, `writeClientPdf` (`client/pdf-write.ts`, type only in `save.ts`; the real function only in the test); `textPdf`, `attachments` (`client/testing/pdf.ts`).
- Produces:
  - `type ClientPdfWriter = (pdf: Uint8Array, json: string, now: Date) => Promise<PdfWrite>`
  - `type ClientSave = { readonly ok: true; readonly bytes: Uint8Array; readonly name: string } | { readonly ok: false; readonly error: string }`
  - `NOTHING_TO_SAVE`, `TOO_MUCH_TO_SAVE` (messages)
  - `saveClient(pdf: Uint8Array, nav: ValuationNav, from: IndustryFrom | null, now: Date, write: ClientPdfWriter): Promise<ClientSave>`
  - `rememberOpened(kvk: string, file: File): void`, `openedFor(kvk: string): File | null`, `forgetOpened(): void`

- [ ] **Step 1: Write the failing tests**

`src/lib/client/save.test.ts`:

```ts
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
```

`src/lib/client/opened.test.ts`:

```ts
import { afterEach, describe, expect, it } from 'vitest';
import { forgetOpened, openedFor, rememberOpened } from './opened';

afterEach(forgetOpened);

describe('the opened PDF', () => {
	const file = new File(['%PDF-1.4'], 'a.pdf', { type: 'application/pdf' });

	it('is given back only for the client it was opened as', () => {
		rememberOpened('12345678', file);
		expect(openedFor('12345678')).toBe(file);
		expect(openedFor('87654321')).toBeNull();
	});

	it('is gone once forgotten, and a new one replaces the old', () => {
		rememberOpened('12345678', file);
		forgetOpened();
		expect(openedFor('12345678')).toBeNull();
		const other = new File(['%PDF-1.4'], 'b.pdf');
		rememberOpened('12345678', file);
		rememberOpened('87654321', other);
		expect(openedFor('12345678')).toBeNull();
		expect(openedFor('87654321')).toBe(other);
	});
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `corepack pnpm vitest run src/lib/client/save.test.ts src/lib/client/opened.test.ts`
Expected: FAIL: `./save` and `./opened` cannot be resolved.

- [ ] **Step 3: Implement**

`src/lib/client/save.ts`:

```ts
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
```

If `PdfWrite`'s error branch type differs from `ClientSave`'s (for example `error` not `readonly`), return `{ ok: false, error: written.error }` instead of `written`.

`src/lib/client/opened.ts`:

```ts
// src/lib/client/opened.ts
// The PDF opened on the Client page, kept in this tab's memory so Save can write into it without asking for it again.
// Browser only: set by the Open form after its upload, never on the server. Gone after a reload, when Save asks.
let opened: { readonly kvk: string; readonly file: File } | null = null;

export function rememberOpened(kvk: string, file: File): void {
	opened = { kvk, file };
}

/** The opened PDF, only when it belongs to this client. */
export const openedFor = (kvk: string): File | null => (opened?.kvk === kvk ? opened.file : null);

export function forgetOpened(): void {
	opened = null;
}
```

- [ ] **Step 4: Run the tests**

Run: `corepack pnpm vitest run src/lib/client/save.test.ts src/lib/client/opened.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/client/save.ts src/lib/client/save.test.ts src/lib/client/opened.ts src/lib/client/opened.test.ts
git commit -m "client: the Save decisions and the opened PDF kept in the tab"
```

---

### Task 3: Access, return path and the `client_opened` event

**Files:**
- Modify: `src/lib/server/page-access.ts` (`ACCESS_PAGES`), `src/lib/return-path.ts` (`RETURN_PATHS`), `src/lib/server/events.ts` (`EVENTS`), `docs/logging.md` (events table)
- Test: `src/lib/server/page-access.test.ts`, `src/lib/return-path.test.ts`

**Interfaces:**
- Produces: the page `/financials/client` (label `Client`) in `ACCESS_PAGES`; `/financials/client` in `RETURN_PATHS`; event name `client_opened`.

- [ ] **Step 1: Write the failing tests**

In `src/lib/server/page-access.test.ts`, next to the existing `accessPageOf` expectations:

```ts
	it('gives the Client page its own permission, apart from Financials and Valuation', () => {
		expect(accessPageOf('/financials/client')).toBe('/financials/client');
	});
```

In `src/lib/return-path.test.ts`:

```ts
	it('returns to the Client page with its client kept', () => {
		expect(returnPath('/financials/client?case=abc&from=kvk')).toBe('/financials/client?case=abc&from=kvk');
	});
```

(Put each inside the file's existing `describe` for that function; match the file's naming.)

- [ ] **Step 2: Run them to verify they fail**

Run: `corepack pnpm vitest run src/lib/server/page-access.test.ts src/lib/return-path.test.ts`
Expected: FAIL: `/financials/client` maps to `/financials`; `returnPath` gives null.

- [ ] **Step 3: Implement**

`ACCESS_PAGES`, after Valuation:

```ts
	{ path: '/financials/valuation', label: 'Valuation' },
	{ path: '/financials/client', label: 'Client' }
```

`RETURN_PATHS`, after `'/financials/valuation'`: `'/financials/client'`.

`EVENTS`, after `login`:

```ts
	client_opened:
		'A client PDF was opened on the Client page: saved (whether it held readable valuation data). Never a name, number or file name.',
```

`docs/logging.md`, in the events table after the `login` row:

```markdown
| `client_opened` | A client PDF or KvK extract was opened on the Client page | `saved` (whether it held readable valuation data) |
```

- [ ] **Step 4: Run every test, since other tests list the pages**

Run: `corepack pnpm test`
Expected: PASS. If a test that lists `ACCESS_PAGES` or the settings grid (for example `src/routes/settings/*.test.ts`, `hooks.server.test.ts`) fails only because the new page is in the list, update that expectation to include `/financials/client` / `Client`; do not change behaviour.

- [ ] **Step 5: Commit**

```bash
git add src/lib/server/page-access.ts src/lib/server/page-access.test.ts src/lib/return-path.ts src/lib/return-path.test.ts src/lib/server/events.ts docs/logging.md
git add -u
git commit -m "client: page access, return path and the client_opened event"
```

---

### Task 4: The Client route on the server (load and Open)

**Files:**
- Create: `src/routes/financials/client/+page.server.ts`
- Create: `src/routes/financials/client/+page.svelte` (a placeholder `<h1>Client</h1>` so the route builds; Task 5 replaces it)
- Test: `src/routes/financials/client/page.server.test.ts`

**Interfaces:**
- Consumes: `openClientPdf` (`#lib/server/client-pdf`), `MAX_KVK_BYTES` (`#lib/server/kvk-pdf`), `startCase`, `caseView` (`#lib/valuation/case-view`), `encodeCase`, `MAX_CASE_ENCODED` (`#lib/valuation/case`), `parseValuationNav` (`#lib/valuation/nav`), `clientHref`, `parseIndustryFrom` (`#lib/client/view`), `logEvent`, `failureFields` (`#lib/server/events`), `getIndustries` (`#lib/server/compare`), `signInConfig` (`#lib/server/session`), `bypassToRestore`, `BYPASS_COOKIE`, `sessionCookieOptions` (`#lib/server/access`).
- Produces: `load` returning `{ configured: boolean; authed: boolean; denied: boolean; nav: ValuationNav; from: IndustryFrom | null; caseView: CaseView | null }`; action `open` that redirects (303) to `clientHref(...)` or fails with `{ message: string; freshHref?: string }`.

- [ ] **Step 1: Write the failing tests**

```ts
// src/routes/financials/client/page.server.test.ts
// The Client page (docs/superpowers/specs/2026-12-06-client-files-design.md): the Open action through the real
// pdf-lib and pdf.js paths, the private loader, and what is logged.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$app/env/private', () => ({
	GOOGLE_CLIENT_ID: 'id',
	GOOGLE_CLIENT_SECRET: 'cs',
	ALLOWED_EMAILS: 'person@example.test',
	SESSION_SECRET: 's'.repeat(32),
	ISR_BYPASS_TOKEN: undefined
}));
vi.mock('#lib/server/compare', () => ({ getIndustries: vi.fn(async () => ['Software (System & Application)']) }));

import { serializeClientFile } from '#lib/client/file';
import { writeClientPdf } from '#lib/client/pdf-write';
import { textPdf } from '#lib/client/testing/pdf';
import { configureEvents, resetEvents } from '#lib/server/events';
import { MAX_KVK_BYTES } from '#lib/server/kvk-pdf';
import { parseValuationNav } from '#lib/valuation/nav';
import { actions, load } from './+page.server';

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

let lines: string[] = [];
beforeEach(() => {
	lines = [];
	configureEvents({ write: (_level, line) => lines.push(line) });
});
afterEach(resetEvents);

const pdfFile = (bytes: Uint8Array, name = 'client.pdf') => new File([bytes.slice()], name, { type: 'application/pdf' });

const open = async (file: File | null, authed = true, headers: Record<string, string> = {}) => {
	const body = new FormData();
	if (file) body.set('file', file);
	try {
		return await (actions.open as unknown as (e: unknown) => Promise<unknown>)({
			locals: { authed },
			request: new Request('http://x.test/financials/client?/open', { method: 'POST', body, headers }),
			url: new URL('http://x.test/financials/client?/open')
		});
	} catch (e) {
		return e;
	}
};

const locationOf = (result: unknown): URL => {
	const location = (result as { location?: string }).location ?? '';
	return new URL(location, 'http://x.test');
};

describe('Open', () => {
	it('starts a new client from a plain extract, with the suggested industry', async () => {
		const result = await open(pdfFile(await textPdf(EXTRACT_LINES)));
		expect(result).toMatchObject({ status: 303 });
		const url = locationOf(result);
		expect(url.pathname).toBe('/financials/client');
		expect(url.searchParams.get('from')).toBe('kvk');
		expect(url.searchParams.get('region')).toBe('europe');
		expect(parseValuationNav(url.searchParams).case).toEqual(extract);
	});

	it('reopens a saved client with its own settings', async () => {
		const nav = { ...parseValuationNav(new URLSearchParams()), case: extract, peers: ['MSFT', 'SAP'] };
		const saved = await writeClientPdf(
			await textPdf(EXTRACT_LINES),
			serializeClientFile(nav, 'industries') ?? '',
			new Date()
		);
		if (!saved.ok) throw new Error('save failed');
		const url = locationOf(await open(pdfFile(saved.bytes)));
		expect(url.searchParams.get('from')).toBe('industries');
		expect(url.searchParams.getAll('peer')).toEqual(['MSFT', 'SAP']);
	});

	it('offers to start fresh when the saved data cannot be read', async () => {
		const saved = await writeClientPdf(await textPdf(EXTRACT_LINES), 'not json', new Date());
		if (!saved.ok) throw new Error('save failed');
		const result = await open(pdfFile(saved.bytes));
		expect(result).toMatchObject({
			status: 400,
			data: { message: "This file's valuation data can't be read." }
		});
		const fresh = (result as { data: { freshHref: string } }).data.freshHref;
		expect(new URL(fresh, 'http://x.test').searchParams.get('from')).toBe('kvk');
	});

	it('refuses without login, without a file, and a file that is not a PDF', async () => {
		expect(await open(pdfFile(await textPdf(EXTRACT_LINES)), false)).toMatchObject({ status: 401 });
		expect(await open(null)).toMatchObject({ status: 400 });
		expect(await open(new File(['hello'], 'a.txt'))).toMatchObject({ status: 400 });
	});

	it('refuses an oversized request before reading the form', async () => {
		const result = await open(pdfFile(await textPdf(['x'])), true, {
			'content-length': String(MAX_KVK_BYTES + 128 * 1024)
		});
		expect(result).toMatchObject({ status: 413 });
	});

	it('logs only whether the file held saved data', async () => {
		await open(pdfFile(await textPdf(EXTRACT_LINES), 'Voorbeeld B.V. (valuation).pdf'));
		const logged = lines.join('\n');
		expect(logged).toContain('"client_opened"');
		expect(logged).toContain('"saved":false');
		for (const secret of ['Voorbeeld', '12345678', '6201', 'valuation).pdf']) expect(logged).not.toContain(secret);
	});
});

describe('load', () => {
	const run = async (query: string, authed = true) => {
		const headers: Record<string, string> = {};
		const result = await (load as unknown as (e: unknown) => Promise<Record<string, unknown>>)({
			locals: { authed, interactive: authed, denied: false },
			url: new URL(`http://x.test/financials/client?${query}`),
			setHeaders: (h: Record<string, string>) => Object.assign(headers, h),
			cookies: { set: vi.fn() }
		});
		return { result, headers };
	};

	it('is never cached', async () => {
		expect((await run('')).headers['cache-control']).toBe('private, no-store');
	});

	it('reads the client and how its industry was chosen from the address', async () => {
		const href = (await open(pdfFile(await textPdf(EXTRACT_LINES)))) as { location: string };
		const { result } = await run(href.location.split('?')[1] ?? '');
		expect(result).toMatchObject({ authed: true, from: 'kvk', nav: { case: extract } });
		expect(result.caseView).not.toBeNull();
	});

	it('gives nothing of the client to someone without access', async () => {
		const { result } = await run('from=kvk', false);
		expect(result).toMatchObject({ authed: false, caseView: null });
	});
});
```

If the `fail`/`redirect` objects SvelteKit throws or returns have other property names (check `case.server.test.ts`, which tests the `kvk` action the same way), adapt `toMatchObject` and `locationOf` to them.

- [ ] **Step 2: Run them to verify they fail**

Run: `corepack pnpm vitest run src/routes/financials/client/page.server.test.ts`
Expected: FAIL: `./+page.server` cannot be resolved.

- [ ] **Step 3: Implement**

```ts
// src/routes/financials/client/+page.server.ts
// The Client page (docs/superpowers/specs/2026-12-06-client-files-design.md): opens a client PDF or a KvK extract
// once, in memory, and sends the client on in the page address. Nothing is stored; only `client_opened` is logged.
import {
	ALLOWED_EMAILS,
	GOOGLE_CLIENT_ID,
	GOOGLE_CLIENT_SECRET,
	ISR_BYPASS_TOKEN,
	SESSION_SECRET
} from '$app/env/private';
import { fail, redirect } from '@sveltejs/kit';
import { clientHref, parseIndustryFrom } from '#lib/client/view';
import type { CompanyData } from '#lib/companies';
import type { Crosswalk } from '#lib/crosswalk';
import companies from '#lib/data/companies.json';
import crosswalk from '#lib/data/crosswalk.json';
import { BYPASS_COOKIE, bypassToRestore, sessionCookieOptions } from '#lib/server/access';
import { openClientPdf } from '#lib/server/client-pdf';
import { getIndustries } from '#lib/server/compare';
import { failureFields, logEvent } from '#lib/server/events';
import { MAX_KVK_BYTES } from '#lib/server/kvk-pdf';
import { signInConfig } from '#lib/server/session';
import { encodeCase, MAX_CASE_ENCODED } from '#lib/valuation/case';
import { caseView, startCase } from '#lib/valuation/case-view';
import { parseValuationNav } from '#lib/valuation/nav';
import type { Actions, PageServerLoad } from './$types';

const companyData: CompanyData = companies;
const crosswalkData: Crosswalk = crosswalk;

export const load: PageServerLoad = async ({ locals, url, setHeaders, cookies }) => {
	setHeaders({ 'cache-control': 'private, no-store' });
	const bypass = bypassToRestore(locals.authed, locals.interactive, ISR_BYPASS_TOKEN);
	if (bypass) cookies.set(BYPASS_COOKIE, bypass, sessionCookieOptions());
	const industries = locals.authed
		? await getIndustries().catch((error: unknown) => {
				logEvent('error', 'nyu_load_failed', { part: 'industry list', ...failureFields(error) });
				return [];
			})
		: [];
	const nav = parseValuationNav(url.searchParams, industries, companyData.countries);
	return {
		configured:
			signInConfig({
				clientId: GOOGLE_CLIENT_ID,
				clientSecret: GOOGLE_CLIENT_SECRET,
				sessionSecret: SESSION_SECRET,
				allowed: ALLOWED_EMAILS
			}) !== null,
		authed: locals.authed,
		denied: locals.denied,
		nav,
		from: parseIndustryFrom(url.searchParams.get('from')),
		caseView:
			locals.authed && nav.case
				? caseView(crosswalkData, nav.case, { sbi: nav.sbi, industry: nav.industry, why: nav.why })
				: null
	};
};

/** A new client from the extract: as the Valuation page's KvK upload starts a case. */
const freshClient = (extract: Parameters<typeof startCase>[1]): string =>
	clientHref(startCase(crosswalkData, extract, parseValuationNav(new URLSearchParams(), [], companyData.countries)), 'kvk');

export const actions: Actions = {
	/** Reads an uploaded client PDF or KvK extract once and opens the client; the file is never stored. */
	open: async ({ locals, request }) => {
		if (!locals.authed) return fail(401, { message: 'Log in to open a client.' });
		const length = Number(request.headers.get('content-length') ?? '0');
		if (length > MAX_KVK_BYTES + 64 * 1024) return fail(413, { message: 'That file is too large for a KvK extract.' });
		const file = (await request.formData()).get('file');
		if (!(file instanceof File) || file.size === 0)
			return fail(400, { message: 'Choose a client PDF or a KvK extract to open.' });
		const opened = await openClientPdf(new Uint8Array(await file.arrayBuffer()));
		if (!opened.ok) return fail(400, { message: opened.error });
		logEvent('info', 'client_opened', { saved: opened.kind === 'saved' });
		if (opened.kind === 'saved') {
			const sp = new URLSearchParams(opened.file.valuation);
			const industry = sp.get('industry');
			// industries are not known here; the page's loader checks the industry again
			const nav = parseValuationNav(sp, industry ? [industry] : [], companyData.countries);
			redirect(303, clientHref(nav, opened.file.industryFrom));
		}
		if (encodeCase(opened.extract).length > MAX_CASE_ENCODED)
			return fail(400, { message: 'The extract lists too many activities.' });
		const fresh = freshClient(opened.extract);
		if (opened.dataError !== undefined) return fail(400, { message: opened.dataError, freshHref: fresh });
		redirect(303, fresh);
	}
};
```

`src/routes/financials/client/+page.svelte` (placeholder until Task 5):

```svelte
<h1>Client</h1>
```

- [ ] **Step 4: Run the tests**

Run: `corepack pnpm vitest run src/routes/financials/client/page.server.test.ts src/lib/server/page-access.test.ts`
Expected: PASS. (`page-access.test.ts` fails for any route missing from `ACCESS_PAGES`/`OPEN_PATHS`; Task 3 added it.)

- [ ] **Step 5: Commit**

```bash
git add src/routes/financials/client/
git commit -m "client: the Client route opens a client PDF or KvK extract"
```

---

### Task 5: The Client page and the end-to-end test

**Files:**
- Modify: `src/routes/financials/client/+page.svelte` (replace the placeholder)
- Modify: `e2e/smoke.spec.ts` (one test)

**Interfaces:**
- Consumes: `data` from Task 4's `load` and `form` from its `open` action; `CLIENT_PATH`, `INDUSTRY_FROM_LABEL`, `caseKvkOf`, `openAction` (`#lib/client/view`); `rememberOpened`, `openedFor` (`#lib/client/opened`); `saveClient` (`#lib/client/save`); `clientPdfName` (`#lib/client/file`); dynamic `import('#lib/client/pdf-write')`.

- [ ] **Step 1: Write the e2e test (fails until the page exists)**

Add to `e2e/smoke.spec.ts` (import `textPdf` from `../src/lib/client/testing/pdf` at the top):

```ts
test('a client opens from a KvK extract, saves into the PDF and reopens with its settings', async ({ page }) => {
	const errors = watchErrors(page);
	await logIn(page);
	await page.goto('/financials/client');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Client');
	await expectAccessible(page);
	const extract = await textPdf([
		'Uittreksel Handelsregister Kamer van Koophandel',
		'KvK-nummer 12345678',
		'Statutaire naam E2E B.V.',
		'SBI-code: 6201 - Ontwikkelen, produceren en uitgeven van software'
	]);
	await page
		.getByLabel('Client PDF or KvK extract')
		.setInputFiles({ name: 'uittreksel.pdf', mimeType: 'application/pdf', buffer: Buffer.from(extract) });
	await page.getByRole('button', { name: 'Open client' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('E2E B.V.');
	await expect(page.getByText('12345678')).toBeVisible();
	await expectAccessible(page);

	// a setting changed in the address is what Save writes
	await page.goto(`${page.url()}&peer=MSFT`);
	await expect(page.getByText('MSFT')).toBeVisible();
	// after a reload the tab no longer holds the PDF, so Save asks for it
	await page
		.getByLabel("The client's PDF")
		.setInputFiles({ name: 'uittreksel.pdf', mimeType: 'application/pdf', buffer: Buffer.from(extract) });
	const download = page.waitForEvent('download');
	await page.getByRole('button', { name: 'Save client' }).click();
	const saved = await download;
	expect(saved.suggestedFilename()).toBe('E2E B.V. (valuation).pdf');
	const savedPath = await saved.path();

	await page.goto('/financials/client');
	await page.getByLabel('Client PDF or KvK extract').setInputFiles(savedPath);
	await page.getByRole('button', { name: 'Open client' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('E2E B.V.');
	await expect(page.getByText('MSFT')).toBeVisible();
	expect(errors).toEqual([]);
});
```

Run: `corepack pnpm run build && corepack pnpm exec playwright test -g "a client opens"`
Expected: FAIL (the placeholder page has no form).

- [ ] **Step 2: Write the page**

```svelte
<!-- src/routes/financials/client/+page.svelte -->
<script lang="ts">
	import type { SubmitFunction } from '@sveltejs/kit';
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { MULTIPLES } from '#lib/catalog';
	import { clientPdfName } from '#lib/client/file';
	import { openedFor, rememberOpened } from '#lib/client/opened';
	import { saveClient } from '#lib/client/save';
	import { INDUSTRY_FROM_LABEL, caseKvkOf, openAction } from '#lib/client/view';
	import Callout from '#lib/components/Callout.svelte';
	import LoginPrompt from '#lib/components/LoginPrompt.svelte';
	import SideLayout from '#lib/components/SideLayout.svelte';
	import SideMenu from '#lib/components/SideMenu.svelte';
	import { regionLabel } from '#lib/valuation/country-set';
	import { valuationHref } from '#lib/valuation/nav';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const nav = $derived(data.nav);
	const client = $derived(nav.case);
	const here = $derived(page.url.pathname + page.url.search);
	// whether this tab still holds the PDF the client was opened from (gone after a reload)
	const haveOpened = $derived(client !== null && openedFor(client.kvk) !== null);
	const multiples = $derived(
		MULTIPLES.filter((m) => nav.multiples.includes(m.id))
			.map((m) => m.label)
			.join(', ') || 'None'
	);
	const region = $derived(
		nav.countries.length > 0
			? `${regionLabel(nav.region)}, custom set ${nav.setName || nav.countries.join(', ')}`
			: regionLabel(nav.region)
	);
	let saveInput: HTMLInputElement | undefined = $state();
	let saveMessage = $state('');
	let saving = $state(false);

	/** Keeps the uploaded file in the tab, for the client the server opened, so Save does not ask for it again. */
	const keepOpened: SubmitFunction = ({ formData }) => {
		const file = formData.get('file');
		return async ({ result, update }) => {
			if (result.type === 'redirect' && file instanceof File) {
				const kvk = caseKvkOf(result.location);
				if (kvk !== null) rememberOpened(kvk, file);
			}
			await update();
		};
	};

	function download(bytes: Uint8Array, name: string): void {
		const url = URL.createObjectURL(new Blob([bytes.slice()], { type: 'application/pdf' }));
		const link = document.createElement('a');
		link.href = url;
		link.download = name;
		link.click();
		setTimeout(() => {
			URL.revokeObjectURL(url);
		}, 1000);
	}

	async function save(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		if (client === null) return;
		const file = openedFor(client.kvk) ?? saveInput?.files?.[0] ?? null;
		if (file === null) {
			saveMessage = "Choose the client's PDF to save into.";
			return;
		}
		saving = true;
		saveMessage = '';
		try {
			// pdf-lib is loaded only now, so the page carries no PDF code until Save is used
			const { writeClientPdf } = await import('#lib/client/pdf-write');
			const saved = await saveClient(new Uint8Array(await file.arrayBuffer()), nav, data.from, new Date(), writeClientPdf);
			if (saved.ok) download(saved.bytes, saved.name);
			else saveMessage = saved.error;
		} finally {
			saving = false;
		}
	}
</script>

<svelte:head>
	<title>{client ? `${client.name} – client` : 'Client'} – Fetch valuation multiples</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<SideLayout>
	{#snippet menu()}
		<SideMenu
			label="Client"
			items={[
				{ href: here, label: 'Overview', current: true },
				{ href: valuationHref(nav), label: 'Valuation', current: false }
			]}
		/>
	{/snippet}
	<main>
		<h1>{client ? client.name : 'Client'}</h1>
		<p class="note">
			Open a client from its KvK extract, or from a client PDF saved here before. Save puts the client's valuation
			settings inside the PDF; nothing is stored on the server.
		</p>

		{#if !data.authed}
			{#if data.configured && data.denied}
				<Callout variant="critical">Your account does not have access to this page. Ask an administrator.</Callout>
			{:else if data.configured}
				<LoginPrompt from={here}>to open a client.</LoginPrompt>
			{:else}
				<Callout variant="negative">This page is not configured on this deployment.</Callout>
			{/if}
		{:else}
			<form
				method="POST"
				action={openAction(nav, data.from)}
				enctype="multipart/form-data"
				class="upload"
				use:enhance={keepOpened}
			>
				<label for="client-file">Client PDF or KvK extract</label>
				<input id="client-file" name="file" type="file" accept=".pdf,application/pdf" required />
				<button type="submit">{client ? 'Open another client' : 'Open client'}</button>
				<span class="hint"
					>Read once and not stored. Only the company name, KvK number, SBI codes and the saved settings are kept, in
					the page address.</span
				>
			</form>
			{#if form?.message}
				<Callout variant="negative"
					>{form.message}{#if form.freshHref}
						<a href={form.freshHref}>Start fresh from the extract</a>{/if}</Callout
				>
			{/if}

			{#if client}
				<h2>Summary</h2>
				<dl class="summary">
					<dt>KvK number</dt>
					<dd>{client.kvk}</dd>
					<dt>SBI activities</dt>
					<dd>
						<ul>
							{#each client.activities as activity (activity.code)}
								<li>{activity.code} {activity.title}{activity.main ? ' (main)' : ''}</li>
							{/each}
						</ul>
					</dd>
					<dt>Damodaran industry</dt>
					<dd>
						{nav.industry ?? 'None chosen'}{#if data.from}, {INDUSTRY_FROM_LABEL[data.from]}{/if}{#if nav.why}.
							Reason: {nav.why}{/if}
					</dd>
					<dt>Figures</dt>
					<dd>{nav.company ? `${nav.company.name} (${nav.company.currency})` : 'None uploaded'}</dd>
					<dt>Peers</dt>
					<dd>{nav.peers.length > 0 ? nav.peers.join(', ') : 'None'}</dd>
					<dt>Multiples</dt>
					<dd>{multiples}</dd>
					<dt>Region</dt>
					<dd>{region}</dd>
				</dl>
				<p><a href={valuationHref(nav)}>Change these on the Valuation page</a></p>

				<h2>Save client</h2>
				<form class="upload" onsubmit={save}>
					{#if !haveOpened}
						<label for="save-file">The client's PDF</label>
						<input id="save-file" type="file" accept=".pdf,application/pdf" bind:this={saveInput} required />
					{/if}
					<button type="submit" disabled={saving}>Save client</button>
					<span class="hint"
						>Downloads {clientPdfName(client.name)} with these settings inside. Needs JavaScript; the PDF does not leave
						your browser.</span
					>
				</form>
				{#if saveMessage}<Callout variant="negative">{saveMessage}</Callout>{/if}
			{/if}
		{/if}
	</main>
</SideLayout>

<style>
	main {
		min-width: 0;
		padding: 0 0 var(--space-12);
	}
	.note {
		color: var(--text-secondary);
	}
	.upload {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		align-items: center;
		margin: var(--space-3) 0;
		padding: var(--space-3) var(--space-4);
		background: var(--surface-card);
		border: 1px solid var(--border-subtle);
		border-radius: var(--radius-md);
	}
	.hint {
		color: var(--text-secondary);
		font-size: var(--text-sm);
	}
	.summary {
		display: grid;
		grid-template-columns: max-content 1fr;
		gap: var(--space-1) var(--space-4);
	}
	.summary dt {
		font-weight: 600;
	}
	.summary dd {
		margin: 0;
	}
	.summary ul {
		margin: 0;
		padding-left: var(--space-4);
	}
</style>
```

Then run `svelte-autofixer` on the file and repeat until it reports nothing. Notes for the implementer:
- `haveOpened` reads plain module state; it is recomputed when the client changes (after Open's redirect), which is when `rememberOpened` has just run. That is enough; do not make `opened.ts` reactive.
- If `new Blob([bytes.slice()])` does not type-check, use `new Blob([new Uint8Array(bytes)])`.
- If `form?.freshHref` is not in the inferred `form` type, it is because one `fail` lacks it; that is fine with `form?.freshHref` as written (SvelteKit unions the shapes). If check still fails, add `freshHref: undefined` to no other branch; instead read it as `form && 'freshHref' in form ? form.freshHref : undefined` in a `$derived`.

- [ ] **Step 3: Check that pdf-lib is not in the page's initial code**

Run: `corepack pnpm run build`, then `grep -l "PDFDocument" .svelte-kit/output/client/_app/immutable/nodes/*.js`
Expected: no node file contains it (pdf-lib sits in its own chunk under `chunks/`, loaded by the dynamic import). If a node file does contain it, find the static import and remove it.

- [ ] **Step 4: Run the e2e test and the checks**

```bash
corepack pnpm exec playwright test -g "a client opens"
corepack pnpm run check
corepack pnpm run lint
corepack pnpm run format:check
```

Expected: all pass, with no page errors, CSP blocks or serious axe violations.

- [ ] **Step 5: Commit**

```bash
git add src/routes/financials/client/+page.svelte e2e/smoke.spec.ts
git commit -m "client: the Client page (open, summary, save) with an end-to-end test"
```

---

### Task 6: ADR-017, documentation, full checks and the pull request

**Files:**
- Create: `docs/adr/0017-client-files.md`
- Modify: `docs/adr/README.md` (table row), `src/lib/overview/adr.ts` (`ADR_THEMES`), `docs/financials.md` (a Client section), `CLAUDE.md` (one line)

- [ ] **Step 1: Write ADR-017**

```markdown
---
status: Accepted
date: 2026-12-07
decision-makers: Jan-Ru Muller (sole maintainer)
---
# ADR-017: Client files: a client's valuation settings saved inside its own KvK extract

- **Accepted:** 2026-12-07, with the Client page (PR 2 of `docs/superpowers/specs/2026-12-06-client-files-design.md`).
- **Component:** `src/lib/client/`, `src/lib/server/client-pdf.ts`, `src/routes/financials/client/`

## Context

The app has two uses: a general demo, and work for a client, a company whose KvK extract is uploaded. For a client,
every setting of its valuation (its Damodaran industry, figures, peers and multiples choices) must be kept together,
saved and restored later. The server is stateless (ADR-001, ADR-002) and must stay so on Vercel, Cloudflare and a VPS.

## Decision

1. **The user keeps the client file; the server stores nothing.** The file is the client's KvK extract PDF with one
   embedded attachment, `valuation.json`, downloaded as `<company name> (valuation).pdf`.
2. **The attachment holds the Valuation page's query string** (as `valuationHref` writes it) and how the industry was
   chosen, in a versioned object (`src/lib/client/file.ts`). Opening a file runs the page's own parser over it again.
3. **Reading on the server, writing in the browser.** The Client page (`/financials/client`, behind login and page
   access, never cached) reads an upload once with unpdf. Save writes the attachment with pdf-lib in the browser, loaded
   only when Save is clicked, so the PDF never goes back to the server.
4. **Signatures are not kept.** Saving rewrites the PDF; signature fields are removed so viewers do not warn. The user
   keeps the original. For now clients are opened from unsigned extracts only.
5. **The open client lives in the page address**, as `co` and `case` already do, so it reaches browser history and
   request logs. Accepted. Logging records only whether an opened file held saved data (`client_opened`).

## Consequences

- No store, no migration, nothing to back up on the server; losing the file loses the client's settings.
- PDF viewers that list attachments show `valuation.json`: hidden from the printed page, not secret.
- pdf-lib 1.17.1 is a new browser dependency, pinned exactly.
- A signed extract that is encrypted would be refused by pdf-lib with a fixed message; it has not been tested.
- The attachment's size is checked after pdf.js unpacks it (a known limit, as for the extract's text).

## Alternatives considered

Storing clients on the server (needs a store; the server stays stateless); XMP metadata (meant for short fields, often
stripped); an incremental PDF update to keep signatures (not needed, few libraries can); sending the client by POST to
keep it out of URLs (every client page would need JavaScript to load).
```

Add to the table in `docs/adr/README.md`:

```markdown
| ADR-017 | Client files: a client's valuation settings saved inside its own KvK extract | Accepted | [0017-client-files.md](0017-client-files.md) |
```

In `src/lib/overview/adr.ts`, `ADR_THEMES`: `'ADR-017': 'Valuation'`.

- [ ] **Step 2: Documentation**

`docs/financials.md`, a new section after "## Valuation page (`/financials/valuation`)" and its body:

```markdown
## Client page (`/financials/client`)

For work on one client (ADR-017). *Open client* takes the client's KvK extract, or a client PDF saved here before; the
server reads it once (`server/client-pdf.ts`, the same 2 MB and 10-page limits as case mode) and stores nothing. A saved
PDF brings back its settings from the embedded `valuation.json`; a plain extract starts a new client as case mode does,
with the suggested Damodaran industry. The client then lives in the page address: the Valuation page's query plus
`from` (how the industry was chosen). The summary lists the KvK number, SBI activities, industry, figures, peers,
multiples and region, with a link to change them on the Valuation page. *Save client* runs in the browser: it loads
pdf-lib, writes `valuation.json` into the PDF the tab opened (or asks for it after a reload), removes signature fields
and downloads `<name> (valuation).pdf`. Only `client_opened` with `saved` is logged. Clients come from unsigned
extracts for now.
```

`CLAUDE.md`, after the **Valuation page** bullet:

```markdown
- **Client page** (`/financials/client`, ADR-017) sits under `/financials` like Valuation: login, page access, `no-store`. A client's settings are saved as `valuation.json` inside its own KvK PDF, written in the browser with pdf-lib (loaded only by Save's dynamic import) and read on the server with unpdf; the server stores nothing and logs only `client_opened`. Details: `docs/financials.md`.
```

- [ ] **Step 3: Run every check CI runs**

```bash
export PATH=/opt/homebrew/opt/node@24/bin:$PATH
corepack pnpm install --frozen-lockfile
corepack pnpm run check:ts-only
corepack pnpm run check
corepack pnpm run lint
corepack pnpm run format:check
corepack pnpm run test:coverage
corepack pnpm run docs
corepack pnpm run build
corepack pnpm run test:e2e
```

Expected: every command exits 0; coverage at or above 95/85/95/95; `docs` without warnings.

- [ ] **Step 4: Commit**

```bash
git add docs/adr/0017-client-files.md docs/adr/README.md src/lib/overview/adr.ts docs/financials.md CLAUDE.md
git commit -m "docs: ADR-017 client files, the Client page in the docs"
```

The controller pushes and opens the pull request after the final review (base: `client/file-format`, or `main` once #251 has merged and the branch is rebased). Do not merge: the owner approves each PR.
