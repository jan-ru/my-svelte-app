# The Client page: a client's settings kept inside its KvK PDF (`/financials/client`)

- **Date:** 2026-12-09
- **Status:** written after the fact; describes the code as it is at release 2026.12.09
- **Issues:** #110 (menus); built in #251 (format), #252 (page), #253 (across pages) and #258 (navigation)
- **Decision record:** ADR-017 (extends ADR-014 and ADR-015)

## Goal

Work for one client: take its KvK extract (*uittreksel Handelsregister*), keep every Valuation setting for it in one
place, save that into a file the analyst keeps, and bring it back later. The server stores nothing; the file is the
client's own KvK PDF with one embedded attachment, `valuation.json`.

This spec describes what the code does now. It replaces two design specs that were written before the feature was
built, `2026-12-06-client-files-design.md` (format, page, across pages) and `2026-12-09-client-navigation-design.md`
(top bar and menu); "Where the code moved" lists the differences. The Valuation page itself is in
`2026-12-08-valuation-multiples-design.md`, and who may open the page in `2026-12-08-page-access-design.md`.

## Decisions

| Question | Decision |
|---|---|
| Where a client lives | In a PDF the analyst keeps. The server reads an upload once and stores nothing (ADR-017). |
| What is saved | `valuation.json`: the Valuation page's query string (as `valuationHref` writes it, so it holds the KvK `case`) and `industryFrom`. |
| Reading | On the server, with unpdf, in the Open action. |
| Writing | In the browser, with pdf-lib, loaded by a dynamic `import()` only when Save is clicked. The PDF never goes back to the server. |
| Signatures | Not kept. Save removes signature fields. Tested with unsigned extracts and one hand-built signed fixture, never a real signed extract. |
| The open client | In the page address while on the Client page, and in the tab's `sessionStorage` between pages. |
| Who may use it | Anyone whose `PAGE_ACCESS` grants `/financials/client` (own permission, apart from Financials and Valuation). |
| Caching | `private, no-store` from the load. Never in a cached copy of any other page. |
| Logging | One event, `client_opened`, with `saved` (a boolean). |

## The client file (`src/lib/client/file.ts`)

- `valuation.json` is `{ app, version: 1, valuation, industryFrom }`. `valuation` is the Valuation query without `?`,
  always with a `case`; `industryFrom` is `'kvk'`, `'industries'` or `null`. The extract (company name, KvK number, SBI
  activities) is the `case` inside `valuation`, read back with `decodeCase`.
- `serializeClientFile(nav, from)` returns `null` without a case, or when the text is longer than `MAX_CLIENT_JSON`
  (16,384 characters).
- `parseClientFile(json)` refuses a text over the limit, one that is not an object with a numeric `version`, a version
  other than 1, a `valuation` that is not a string, an unknown `industryFrom`, or a `case` that does not decode. A newer
  version gets its own message (`CLIENT_FILE_NEWER`), the rest `CLIENT_FILE_UNREADABLE`. Unknown fields are ignored.
- The `valuation` text comes from a file the user supplies. It is never put into a URL as it is: the Open action runs
  it through `parseValuationNav` and builds the address with `clientHref`.
- `clientPdfName(name)` gives `<company name> (valuation).pdf`: characters a file system refuses are dropped, the name
  is capped at 80 characters, and an empty name becomes `client`.

## Opening a file

The Open form (`aria-label="Open a client"`, a plain multipart POST that works without JavaScript; with it, `use:enhance`
keeps the uploaded file in memory, see "Save") posts to `?/open&<the current client's query>`.

1. Without login (`locals.authed` false) the action fails with 401. A `content-length` over `MAX_KVK_BYTES` plus 64 KB
   fails with 413 before the form is read. No file, or an empty one, fails with 400.
2. `openClientPdf` (`src/lib/server/client-pdf.ts`) checks the file with `checkKvkUpload` (2 MB, a PDF; shared with case
   mode), then reads the `valuation.json` attachment with unpdf (`getAttachments`, then `getAttachmentContent`), on a copy
   of the bytes because pdf.js may take over the buffer. A PDF over `MAX_KVK_PAGES` has no attachment read, so
   `readKvkPdf` refuses it with its own message.
3. An attachment that is missing, cannot be read by pdf.js, is over `MAX_CLIENT_JSON` or is not UTF-8 is treated as no
   saved data; the last two are handed to `parseClientFile` in a form it refuses, so the analyst is told.
4. A readable `valuation.json` gives `kind: 'saved'`. Otherwise the extract's text is read with `readKvkPdf`
   (a scan without text, a file that is not a KvK extract and the page limit are refused as in case mode) and the result
   is `kind: 'new'`, with `dataError` when an attachment was there but unreadable.
5. The action logs `client_opened` with `saved: true` for `'saved'`, `false` otherwise. Nothing else is logged.

Saved client: the `valuation` text is parsed with the saved industry as the only known industry, and the extract is read
again from the PDF's own text. The saved KvK number must equal the extract's, or the action fails with 400 and "This
file's saved client does not match its KvK extract." (a settings file copied into another company's PDF is refused).
Otherwise it redirects (303) to the Client address for that client, plus `opened=saved`.

New client: more activities than `MAX_CASE_ENCODED` allows fail with 400. Otherwise `startCase` suggests the Damodaran
industry (`from=kvk`) and the action redirects with `opened=new`. When an attachment was there but unreadable, the action
fails with 400, the data error, and a *Start fresh from the extract* link to that new client; nothing is cleared.

## The Client page (`+page.server.ts`, `+page.svelte`)

- The load sets `cache-control: private, no-store`, restores the bypass cookie as the other private pages do, and parses
  the address with `parseValuationNav` against the NYU industry list. The industry named in the address is kept as it is
  (`savedIndustry`), so Save never erases one the list cannot confirm; `industryCheck` is `ok`, `gone` ("no longer
  available") or `unchecked` ("could not be checked", when the list did not load). Someone without access gets no client
  and no case view.
- The summary lists the KvK number, SBI activities (main marked), industry and how it was chosen, figures, peers,
  multiples and region, with a link to change them on the Valuation page, and *Close client*.
- *Not saved yet* shows while the stored client differs from its saved baseline (`unsaved`).
- A logged-out visitor sees the login prompt, a denied one "Your account does not have access to this page. Ask an
  administrator." The page is `noindex`.

## Save

- *Save client* needs scripts: its controls stay disabled until the page has hydrated, so a plain submit cannot reload the
  page. The PDF comes from the tab's memory (`opened.ts`, set by the Open form after its redirect, only for the KvK
  number it was opened as, gone after a reload) or from a file the analyst chooses.
- Save imports `pdf-write.ts` (pdf-lib) at that moment, then `saveClient(pdf, nav, from, now, write)` (`save.ts`) decides:
  no case gives "Open a client before saving."; settings too large for the file give "This client's settings are too large to
  save."; otherwise the writer runs. The industry written is the one in the address, not the checked one.
- `writeClientPdf` loads the PDF with `updateMetadata: false`, removes every earlier `valuation.json` (its file
  specification, data stream and `/AF` entry), removes signature fields, attaches the new JSON
  (`application/json`) and saves with `updateFieldAppearances: false`. Signature removal is low-level: it takes `/FT /Sig`
  fields out of `/AcroForm /Fields` and the pages' `/Annots`, drops their widgets and the value `/V`, and clears
  `SigFlags` and `Perms`. It never calls `getForm()`, so a file without an AcroForm gets none. Any failure gives the fixed
  message "That PDF can't be saved with the client's data."
- The browser downloads `<name> (valuation).pdf`. The query Save started with becomes the new baseline, unless the open
  client changed meanwhile.

## The tab session (`src/lib/client/session.ts`)

- `sessionStorage` key `client` holds `{ query, saved }`: the Client page's canonical query (the Valuation query, the
  multiples in catalog order, plus `from`) and the query last opened or saved. A value over `MAX_STORED` (65,536
  characters) or one that does not hold a case is ignored. All three helpers (`loadClient`, `storeClient`, `forgetClient`)
  never throw, so blocked storage only means the client is not carried.
- On the Client page the address is the truth: an address with a client is shown and stored (`onClientPage`); a bare
  address goes to the stored client (`goto`, replacing history). `opened=saved` sets the baseline to the opened query,
  `opened=new` to none; the page then drops the `opened` parameter. For a logged-out or denied visitor the page reads and
  stores nothing.
- `storeClient` and `forgetClient` send `client-changed` on `window` after they write (not when storage fails, and not
  where there is no window).
- Valuation: for a person who may use the Client page, on an unlocked page whose case has the stored client's KvK number,
  `onValuationPage` writes the page's settings into the stored client and keeps its `from`. Another company's case never
  overwrites it. An empty industry list (it could not load) keeps the stored industry. The case block shows *Back to the
  client*.
- Valuation and /industries are linked to the client through `valuationPageHref` (the query without `from`) and
  `clientPageHref`.

## Use for client (`/industries`)

When exactly one industry is selected, the person may use the Client page (`data.mayUseClient`) and the tab holds a client
with a name, the page shows *Use <industry> for <name>*, only in the browser once the storage is read, never in the cached
copy. Its link opens Valuation with the client's settings and that industry; clicking it stores `useIndustry(client,
industry)`, which sets `industry`, drops the reason (`why`) and sets `from=industries`. A link opened in a new tab may start
without the client and without `from=industries` (ADR-017, known limits).

## The Client menu and Client in the top bar

- `mainLinks(pathname, { client })` (`src/lib/nav.ts`) adds *Client* after Valuation, linking to the bare `/financials/client`
  (kept equal to `CLIENT_PATH` by a test). `AppHeader` gets it from the root layout's `mayUseClient`, which
  `+layout.server.ts` passes only on an interactive request. The bare address goes to the stored client or shows the Open
  form.
- `clientMenu(stored, pathname)` (`menu.ts`, pure) gives `undefined` with no client, otherwise the heading (the client's
  name, or `Client`), `unsaved`, and three items: *Overview* (`clientPageHref`), *Valuation* (`valuationPageHref`) and
  *Industry* (`/industries` with one `industry` parameter per industry of the client; greyed out with "Choose an industry
  on Valuation first" when it has none). The item for the current path is marked.
- `ClientMenuPanel.svelte` draws it (name, *Not saved yet*, a `SideMenu` labelled Client). `ClientMenu.svelte` reads the
  tab's storage in an `$effect` only when `mayUseClient`, on every navigation and on `client-changed`; it draws nothing on the
  server, in the cached copy, or without a client. It sits above the page's own menu in the Explore layout, Financials and
  Valuation. The Client page draws the panel itself from its address, so it works without JavaScript, with the stored
  client's unsaved state added in the browser.

## Logout

The logout form's submit handler in `AppHeader` calls `forgetClient()` and `forgetOpened()`, which empties the tab's client
and the kept PDF, and the form then submits as it is. Without JavaScript the handler does not run and logout only logs out; a
client stays in a tab whose logout did not run until the tab closes.

## Privacy, logging and access

- The page and its action log one event, `client_opened`, with only `saved`. Never a name, KvK number, ticker, file name or
  upstream text.
- Client settings appear in the page address, so they reach browser history and request logs (accepted in ADR-017).
- The page is under `/financials`, so it shares the login, page access (`ACCESS_PAGES`, `RETURN_PATHS`) and the private,
  `no-store` caching of Financials and Valuation. The `mayUseClient` local is checked against this fixed route.

## Where the code moved from the two design specs

- The path is `/financials/client`, not `/client`.
- An unreadable attachment is not a dead end: the action fails with 400, the data error and a *Start fresh from the extract*
  link. A saved client whose KvK number does not match its own extract is also refused; the first spec did not say so.
- A saved peer that no longer exists is not checked on opening; only the industry is (`industryCheck`). The peer-screen
  ticks are still not saved.
- A signed extract is still an open question, as in the first spec: no real signed extract is tested, only a hand-built
  signed fixture.
- The navigation spec types the menu items as `SideMenuItem` (`MenuItem` from `company-menu.ts` in the code), names the
  header option `mayUseClient` (the `AppHeader` prop is `client`), and says the Industry link carries "the client's
  industries"; the code carries every `industry` value of its query.

## Testing

- `src/lib/client/*.test.ts`: the file format, saving, writing into a PDF, the session rules, the menu and the opened PDF
  (real pdf-lib and unpdf paths, with small hand-built fixtures, never a real extract).
- `src/lib/server/client-pdf.test.ts` and `src/routes/financials/client/page.server.test.ts`: opening, refusals, logging,
  caching, the Save controls as the server draws them, and which files can load pdf-lib.
- `src/lib/components/site-views.test.ts`: the menu components and the top bar link. `src/lib/nav.test.ts`: `mainLinks`.
- `e2e/smoke.spec.ts` (Playwright, not cited below): open a plain extract, change settings, Save, reopen the saved PDF.
- A real signed extract has no test: opening, saving and reopening a signed one, and the signature removal, are tested
  only on a hand-built signed file.

## Out of scope

- Keeping clients on the server, a client list, or keeping client data out of addresses.
- Peer-screen ticks in the client file.
- Signed or encrypted extracts: a real signed one is untested (only a hand-built signed fixture is).
- Who may open the page (`2026-12-08-page-access-design.md`) and the valuation itself
  (`2026-12-08-valuation-multiples-design.md`).

## Behaviour

Each statement cites the Vitest tests that prove it (jan-ru/control-tower ADR-0016), as `file::describe::test`.

- A plain KvK extract starts a new client with the suggested Damodaran industry, and a saved client PDF reopens with its
  own settings, both through the real pdf.js path.
  `src/routes/financials/client/page.server.test.ts::Open::starts a new client from a plain extract, with the suggested industry`
  `src/routes/financials/client/page.server.test.ts::Open::reopens a saved client with its own settings`
  `src/lib/server/client-pdf.test.ts::openClientPdf::starts a new client from a plain extract, through the real pdf.js path`
  `src/lib/server/client-pdf.test.ts::openClientPdf::reopens a saved client from its attachment, through the real pdf-lib and pdf.js paths`
- When the saved data cannot be read, the extract still opens as a new client with a message and a link to start fresh;
  an attachment pdf.js cannot read or that is oversized counts as no attachment, without passing on pdf.js's error.
  `src/routes/financials/client/page.server.test.ts::Open::offers to start fresh when the saved data cannot be read`
  `src/lib/server/client-pdf.test.ts::openClientPdf::falls back to the extract, with a message, when the attachment cannot be read`
  `src/lib/server/client-pdf.test.ts::openClientPdf::treats an attachment pdf.js cannot read as no attachment, without passing on its error`
  `src/lib/server/client-pdf.test.ts::openClientPdf::ignores an oversized attachment`
  `src/lib/server/client-pdf.test.ts::unpdfAttachment::is null for a PDF without one`
- A saved client whose KvK number is not the one in its own extract is refused.
  `src/routes/financials/client/page.server.test.ts::Open::refuses a saved client whose KvK number is not the one in its extract`
- Opening refuses without login, without a file, a file that is not a PDF, an oversized request (before the form is read),
  a file that is too large and a saved client over the page limit.
  `src/routes/financials/client/page.server.test.ts::Open::refuses without login, without a file, and a file that is not a PDF`
  `src/routes/financials/client/page.server.test.ts::Open::refuses an oversized request before reading the form`
  `src/lib/server/client-pdf.test.ts::openClientPdf::refuses a file that is too large or not a PDF before reading it`
  `src/lib/server/client-pdf.test.ts::openClientPdf::refuses a saved client that is over the page limit, as it does a plain extract`
- The client file round-trips, needs a case, refuses a newer version with its own message and a text that is too large,
  never writes one it would refuse, and ignores unknown fields.
  `src/lib/client/file.test.ts::serializeClientFile and parseClientFile::round-trips a client`
  `src/lib/client/file.test.ts::serializeClientFile and parseClientFile::keeps "no industry origin" as null`
  `src/lib/client/file.test.ts::serializeClientFile and parseClientFile::needs a case: a client always has a KvK extract`
  `src/lib/client/file.test.ts::serializeClientFile and parseClientFile::refuses a newer version with its own message`
  `src/lib/client/file.test.ts::serializeClientFile and parseClientFile::refuses a file that is too large before parsing it`
  `src/lib/client/file.test.ts::serializeClientFile and parseClientFile::does not write a file that parseClientFile would refuse for its size`
  `src/lib/client/file.test.ts::serializeClientFile and parseClientFile::ignores unknown fields`
- The saved PDF is named after the company, without characters a file system refuses, and capped.
  `src/lib/client/file.test.ts::clientPdfName::names the saved file after the company`
  `src/lib/client/file.test.ts::clientPdfName::drops characters a file system refuses, and falls back to "client"`
  `src/lib/client/file.test.ts::clientPdfName::caps a long name`
- Save writes `valuation.json` into the PDF, replaces it on a second save rather than adding another, and the server can
  read back what was written.
  `src/lib/client/pdf-write.test.ts::writeClientPdf::adds valuation.json to a plain extract`
  `src/lib/client/pdf-write.test.ts::writeClientPdf::replaces the attachment on a second save instead of adding another`
  `src/lib/client/save.test.ts::saveClient::writes the client into the PDF and names the download`
  `src/lib/client/save.test.ts::saveClient::writes data the server can read back`
- Save removes signature fields, adds no AcroForm to a file that had none, and refuses something that is not a PDF with a
  fixed message.
  `src/lib/client/pdf-write.test.ts::writeClientPdf::removes signature fields, so viewers do not report a broken signature`
  `src/lib/client/pdf-write.test.ts::writeClientPdf::adds no AcroForm to a file that had none`
  `src/lib/client/pdf-write.test.ts::writeClientPdf::refuses something that is not a PDF with a fixed message`
- Save refuses without a client (before touching the PDF) and for settings too large for the format, and passes on the
  writer's fixed message.
  `src/lib/client/save.test.ts::saveClient::refuses without a client, before touching the PDF`
  `src/lib/client/save.test.ts::saveClient::refuses settings too large for the file format`
  `src/lib/client/save.test.ts::saveClient::passes on the writer's fixed message`
- Save loads pdf-lib only when it is clicked, and its controls stay disabled until the page has hydrated.
  `src/routes/financials/client/page.server.test.ts::Save::loads pdf-lib only when it is clicked: nothing but a dynamic import reaches the PDF writer`
  `src/routes/financials/client/page.server.test.ts::Save::draws its controls disabled until the page has hydrated`
- The PDF the client was opened from is kept in the tab's memory only for that client, and is gone once forgotten.
  `src/lib/client/opened.test.ts::the opened PDF::is given back only for the client it was opened as`
  `src/lib/client/opened.test.ts::the opened PDF::is gone once forgotten, and a new one replaces the old`
- The Client page's address is the Valuation query plus how the industry was chosen, and reads back through
  `parseValuationNav`; the Open form posts back to the same client.
  `src/lib/client/view.test.ts::clientHref::is the Valuation query on the client path, with how the industry was chosen`
  `src/lib/client/view.test.ts::clientHref::round-trips through parseValuationNav`
  `src/lib/client/view.test.ts::openAction::posts to the open action and keeps the current client`
- The load reads the client and its industry origin from the address, keeps an industry the list no longer has (and says
  so) or could not check, and gives nothing of the client to someone without access.
  `src/routes/financials/client/page.server.test.ts::load::reads the client and how its industry was chosen from the address`
  `src/routes/financials/client/page.server.test.ts::load::keeps the industry and says it was checked`
  `src/routes/financials/client/page.server.test.ts::load::keeps an industry the list no longer has, and says so`
  `src/routes/financials/client/page.server.test.ts::load::keeps the industry when the list could not be loaded`
  `src/routes/financials/client/page.server.test.ts::load::has no industry to check when the address names none`
  `src/routes/financials/client/page.server.test.ts::load::gives nothing of the client to someone without access`
- The tab session keeps the client's canonical query, reads a stored client back, ignores anything that is not a client or
  is over the bound, and never throws when storage refuses or fails on access.
  `src/lib/client/session.test.ts::clientQueryOf::is the canonical Client query, whatever order the address had`
  `src/lib/client/session.test.ts::clientQueryOf::is null without a case`
  `src/lib/client/session.test.ts::parseStored::reads a stored client back, canonical`
  `src/lib/client/session.test.ts::parseStored::refuses anything else`
  `src/lib/client/session.test.ts::parseStored::refuses a value just over the bound`
  `src/lib/client/session.test.ts::storage::stores, loads and forgets the client under one key`
  `src/lib/client/session.test.ts::storage::never throws when storage refuses`
  `src/lib/client/session.test.ts::storage that throws on access::neither throws nor returns a client when reading the tab storage itself throws`
- A client is "not saved yet" until its query is the saved one, also after a save and a reload; Open sets the baseline.
  `src/lib/client/session.test.ts::the stored client::is unsaved until its query is the saved one`
  `src/lib/client/session.test.ts::onClientPage::takes the baseline from what Open opened`
  `src/lib/client/session.test.ts::onClientPage::keeps the baseline of the same client, and starts unsaved for another`
  `src/lib/client/session.test.ts::canonical form without m::stays unsaved after a save and a reload when the address had no m`
- Valuation updates the stored client only for the same KvK number, keeps `from`, and keeps an industry the page could not
  check; another case, no case, no client or no change leaves the store alone.
  `src/lib/client/session.test.ts::onValuationPage::takes the Valuation settings of the same client and keeps from`
  `src/lib/client/session.test.ts::onValuationPage::leaves the store alone for another case, no case, no client, or no change`
  `src/lib/client/session.test.ts::onValuationPage::drops the industry the page cleared, but keeps one the page could not check`
- Use for client sets the industry picked on /industries as the client's, clears the reason and records `from=industries`.
  `src/lib/client/session.test.ts::useIndustry::sets the industry, picked on Industries, and clears the reason`
- Use for client is shown only to a person who may use the Client page, in the browser, with exactly one industry
  selected and a named client open, and never on the cached copy.
  `src/lib/client/session.test.ts::useForClientOf::offers the link only to a person who may use the Client page, with one industry and a named client`
  `src/lib/client/session.test.ts::useForClientOf::reads the tab only when the person and the selection allow a link`
  `src/routes/(explore)/industries/page.server.test.ts::industries page::draws Use for client only in the browser, never in the server-rendered page`
  `src/routes/layout.server.test.ts::root layout load::hides admin and mayUseClient on a request that may be cached`
- `storeClient` and `forgetClient` send `client-changed` on `window`, not when storage fails and not without a window.
  `src/lib/client/session.test.ts::the client-changed event::is sent after storing and after forgetting`
  `src/lib/client/session.test.ts::the client-changed event::is not sent when storage fails`
  `src/lib/client/session.test.ts::the client-changed event::is skipped without a window, as on the server`
- The Client menu is empty with no client, headed by the client's name (or `Client`), says when it is not saved, links
  Overview, Valuation and Industry with the client, marks the current page, and greys Industry out until the client has one.
  `src/lib/client/menu.test.ts::clientMenu::is undefined with no client open`
  `src/lib/client/menu.test.ts::clientMenu::is headed by the client's name, and says when it is not saved`
  `src/lib/client/menu.test.ts::clientMenu::falls back to Client without a name`
  `src/lib/client/menu.test.ts::clientMenu::links Overview, Valuation and Industry with the client`
  `src/lib/client/menu.test.ts::clientMenu::marks nothing on another page`
  `src/lib/client/menu.test.ts::clientMenu::greys out Industry until the client has one`
  `src/lib/client/menu.test.ts::industriesHref::selects the client industry on Industries`
  `src/lib/client/menu.test.ts::industriesHref::keeps every industry value, in order`
  `src/lib/client/menu.test.ts::industriesHref::is null without an industry`
- The menu components draw the client's name, its three pages and the unsaved mark, and `ClientMenu` draws nothing on the
  server, so a cached page never holds it.
  `src/lib/components/site-views.test.ts::ClientMenuPanel::shows the client's name above its three pages, in a menu labelled Client`
  `src/lib/components/site-views.test.ts::ClientMenuPanel::says when the client is not saved`
  `src/lib/components/site-views.test.ts::ClientMenu::renders nothing on the server: the client lives in the browser tab`
- *Client* is in the top bar after Valuation, only for someone who may use the Client page, linking to the bare Client
  address, which `mainLinks` and `AppHeader` both show.
  `src/lib/nav.test.ts::mainLinks::adds Client after Valuation only when asked`
  `src/lib/nav.test.ts::mainLinks::links Client to the bare Client page and marks it there`
  `src/lib/nav.test.ts::mainLinks::keeps its own copy of the Client address equal to the client module`
  `src/lib/components/site-views.test.ts::AppHeader::shows Client only when the person may use the Client page`
- Logging out clears the tab's stored client and the kept PDF.
  `src/lib/components/site-views.test.ts::AppHeader::clears the tab's client and kept PDF when the logout form is submitted, and only then`
  `src/lib/client/session.test.ts::storage::stores, loads and forgets the client under one key`
  `src/lib/client/opened.test.ts::the opened PDF::is gone once forgotten, and a new one replaces the old`
- The page logs one event, `client_opened`, with only whether the file held saved data, and no name, number or file name.
  `src/routes/financials/client/page.server.test.ts::Open::logs only whether the file held saved data`
- The page is never cached, and `mayUseClient` reaches a page only on an interactive request, so no cached copy shows Client
  or the Client menu.
  `src/routes/financials/client/page.server.test.ts::load::is never cached`
  `src/routes/layout.server.test.ts::root layout load::hides admin and mayUseClient on a request that may be cached`
  `src/routes/layout.server.test.ts::root layout load::passes admin and mayUseClient on an interactive request`
- The Client page is its own permission, and hooks say whether a person may use it, never an anonymous visitor.
  `src/lib/server/page-access.test.ts::accessPageOf::gives the Client page its own permission, apart from Financials and Valuation`
  `src/hooks.server.test.ts::handle: page access (ADR-015)::says whether the person may use the Client page, on any page`
  `src/hooks.server.test.ts::handle: page access (ADR-015)::never lets an anonymous visitor use the Client page`
- A signed KvK extract (a hand-built fixture with a signature field; no real signed extract is tested) opens as a new
  client, and a client saved into it reopens with its settings and without the signature field.
  `src/routes/financials/client/page.server.test.ts::Open::opens a hand-built signed extract, and reopens a client saved into it without its signature field`
