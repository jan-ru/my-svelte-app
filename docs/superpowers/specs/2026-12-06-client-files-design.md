# Client files: a private workspace per client, saved inside the KvK PDF

Date: 2026-12-06. Status: design approved; PR 1 (format) implemented; PR 2 (Client page) merged; PR 3 (across pages) implemented.
Related: #110 (menus), #203 (case mode), ADR-014 (login), ADR-015 (page access).

## Why

The app has two uses:

1. **A general demo**, as it is now: public pages (Multiples, Explore) and the private Financials and Valuation pages.
2. **Work for a client**: a company whose KvK extract (*uittreksel Handelsregister*) is uploaded. Everything about that client (its Damodaran industry, its figures, its peers, its multiples choices) should be kept together, saved, and restored later, so that opening the client again brings back every setting.

Today the Valuation page's case mode reads a KvK extract and builds a case, but the case lives only in the URL. It can be downloaded as Markdown but not loaded back.

## Decisions

| Question | Decision |
|---|---|
| Where does a client's data live? | In a file the user keeps. The server stores nothing. |
| Which file? | The KvK PDF itself, with the data embedded as an attachment, saved under a new name. |
| PDF signatures | Not kept. Saving rewrites the PDF; the signature field is removed so viewers do not warn. The user keeps the original. |
| What is saved | Everything the Valuation page uses, plus the client's Damodaran industry and how it was chosen. |
| Where is the open client kept while working? | Session storage in the browser tab, handed to pages through the URL (option 1). |
| JavaScript | One small shared script on the client pages. Public pages stay without JavaScript. |

Rejected: storing clients on the server (needs a store and server-side client data; ADRs keep the server stateless); XMP metadata (meant for short fields, often stripped); an incremental PDF update to keep signatures (signatures are not needed, and few libraries can do it); sending the client by POST to keep it out of URLs (every client page would need JavaScript to load, and the Valuation page would need rework).

## The client file

The original KvK PDF plus one embedded file, `valuation.json`, saved as `<company name> (valuation).pdf`. PDF viewers that support attachments list it, so it is hidden from the printed page but not secret.

`valuation.json` is one object, `version: 1`:

- **From the extract:** company name, KvK number, SBI activities (code, description, main or secondary). Never owners, directors, addresses or dates, as now.
- **Damodaran industry:** the industry name, how it was chosen (`kvk`, with the SBI → NACE → crosswalk chain, or `industries`, picked on /industries), and the one-line reason when it differs from the KvK suggestion.
- **From the Valuation page:** the case (chosen SBI codes, included secondary activities, added classes), the company figures (what `co` holds today), the peer tickers, the peer-screen ticks (sector rows × countries), and the multiples choices (which multiples, region or country set, trailing or forward).

Encoding (decided in PR 1): `valuation` is the Valuation page's query string, as `valuationHref` writes it, so the page's own parser checks it again when a file is opened; the extract is the `case` inside it. The peer-screen ticks join once a later PR puts them in the URL (deferred from PR 3: they need new Valuation query fields).

The view on /industries (measure, country, band) is not saved: it is a way of looking, not a client setting.

`src/lib/client/file.ts` (pure) builds and parses this object: it checks the shape and the version, ignores unknown fields, and refuses a broken file or a newer version with a reason.

## Pieces

1. **`src/lib/client/file.ts`**: the format above. Pure.
2. **Reading and writing the attachment.** Reading on the server, in the existing upload path: the new `server/client-pdf.ts` (unpdf) reads an embedded `valuation.json` if present, and `server/kvk-pdf.ts` exports `checkKvkUpload` for the shared limits. pdf.js 5 returns attachment bytes through `getAttachmentContent`. Writing in the browser with pdf-lib, so the PDF never goes back to the server. PR 1 found that pdf-lib's API replaces an attachment and removes a signature field in neither case; both are done by low-level object removal: the attachment's file specification, its embedded stream and its `/AF` entry; signature fields read from `/AcroForm /Fields` and removed from `/Fields` and the pages' `/Annots`. This never calls `getForm()`, and the file is saved with `updateFieldAppearances: false`. For now clients are opened from unsigned extracts only (decided 2026-12-07); a real signed extract has not been tested (the fixtures are hand-built) and stays an open question. If a signed extract turns out to be encrypted, pdf-lib refuses it and Save shows its fixed error message.
3. **Client page at `/financials/client`** (written `/client` below), beside Valuation, so it shares /financials' login, private caching and `$app/env/private` rule without new exceptions. Behind login and page access, never cached. It offers:
   - **Open client PDF**: a form upload that works without JavaScript.
   - **Summary**: name, KvK number, SBI codes, Damodaran industry and how it was chosen, figures, peers, multiples choices; each with a link to the page where it is changed; a "not saved yet" mark after a change.
   - **Save client**: downloads `<name> (valuation).pdf`.
4. **`src/lib/client/session.ts`** (the one script, pure functions plus a thin wiring part): keeps the open client in session storage; adds its settings to links inside the client area, in the URL parameters those pages already read; updates the stored client when a setting changes on the Valuation page or through **Use for client** on /industries.
5. **Use for client** on /industries: shown to signed-in people with access while a client is open; sets the selected industry as the client's Damodaran industry (`industries`) and opens the Valuation page with it.
6. **Navigation (#110)**: the top bar gets **Client**, shown only to people with access to it. Its side menu: Overview, Valuation, Industry.

## Flow

**Open.** The server reads the upload once (limits as now: 2 MB, 10 pages, a scan without text is refused) and stores nothing.
- With `valuation.json`: checked and returned as the saved client; the extract fields come from it.
- Without: a new client from the extract, as case mode does today, with the suggested Damodaran industry.
- The page puts the client in session storage. Without JavaScript the summary still shows, but links do not carry the client on.

**Work.** Links inside the client area carry the client's settings in the URL. Changes on the Valuation page and Use for client update the stored client.

**Save.** In the browser: add or replace `valuation.json` (never a second copy), remove the signature field, download. The PDF bytes are kept in memory for the tab; after a reload they are gone and Save asks for the PDF again, keeping the settings.

## Errors

None of these clears an open client.

| Case | Behaviour |
|---|---|
| Attachment broken or a newer version | "This file's valuation data can't be read", with the option to start fresh from the extract |
| Not a KvK extract | The existing refusal |
| Too large, too many pages, a scan | The existing limits and messages |
| A saved peer or industry no longer exists after a data refresh | Shown as "no longer available"; the rest loads |

## Privacy and access

- `/client` is in `ACCESS_PAGES` and `RETURN_PATHS`, private and `no-store`, like /financials.
- Client data appears in URLs inside the client area, as `co` and `case` do today, so it reaches browser history and request logs. Accepted.
- Logging: a new event `client_opened` with only whether the file had saved data. Never a company name, KvK number, ticker, file name or upstream text.
- The attachment holds only what the app uses.

Known limit (PR 1): the server checks the attachment's size (`MAX_CLIENT_JSON`) only after pdf.js has unpacked it, so a compressed stream inside a 2 MB upload can take a lot of memory before it is refused. Reading the extract's text already unpacks page streams the same way, and only signed-in people with access can upload; a size cap while unpacking is left for a later PR.

## Testing

- `client/file.ts`: round trip, version and shape checks, broken and newer files, unknown fields.
- Attachment: add, read back, replace on a second save, a PDF without one, a signed PDF. Fixtures are small hand-built PDFs, never a real extract.
- The open action: with and without data, wrong files, limits, and no personal data in logs or responses.
- `client/session.ts`: link rewriting and store updates as pure functions.
- Access and caching: `page-access.test.ts` and the caching tests cover `/client`.
- e2e: open a plain extract fixture, change the industry, save, reopen the saved PDF, check the settings came back; CSP and axe as for every page.

## Documentation

- ADR-017 "Client files": the decisions above. Needs a theme in `ADR_THEMES`.
- `docs/financials.md`: a Client section. CLAUDE.md: one line on `/client`.

## Order of work

Separate PRs, each reviewable on its own:

1. **Format**: `client/file.ts` and reading and writing the attachment, with tests; adds pdf-lib. No UI.
2. **Client page**: open, summary, save; access, logging, ADR-017.
3. **Across pages**: `client/session.ts`, the Valuation page updating the stored client, Use for client on /industries.
4. **Navigation (#110)**: Client in the top bar and its side menu. Closes #110 with its decisions recorded: the top bar holds sections, the side menu the pages within one; Financials and Valuation stay as they are.

## Out of scope

Keeping clients on the server, a client list, keeping client data out of URLs, the Evening and high-contrast themes (#233).
