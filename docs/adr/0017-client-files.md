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

## Across pages (PR 3)

- **The tab keeps the open client.** `sessionStorage` holds `{ query, saved }` (`src/lib/client/session.ts`): the client's
  canonical query (multiples in catalog order) and the query last saved into its PDF. Its helpers never throw, so a
  blocked or full store only means the client is not carried.
- **The address is the truth.** A Client address with a query is shown as it is and stored. A bare Client address goes to
  the stored client. Opening a file redirects with `opened=saved|new`, which the page strips after it stores the client.
- **Valuation updates the stored client for the same KvK number only**, keeps `from`, and keeps an unchecked industry.
  Another company's case never overwrites the open client. A "Back to the client" link sits inside the case block.
- **Use for client** on /industries sets the open client's industry (`from=industries`) and opens Valuation. It is shown
  only to people who may use the Client page (`locals.mayUseClient`, from the root layout on interactive requests), only
  in the browser once the tab's client is read, only when exactly one industry is selected, and never on the cached
  public copy of /industries.
- **Not saved yet** compares the open client's query with the saved baseline; Save sets the baseline. **Close client**
  empties the tab's client and returns to the empty Client page.

Logout clears the tab's stored client and the kept PDF (the logout form's submit handler; without JavaScript it only
logs out). The Client page also does nothing with storage for a logged-out or denied visitor, and the Valuation page
stores and links the client only for people who may use the Client page.

Client in the top bar and a Client menu above the side menu of every page that has one (#110, `docs/superpowers/specs/2026-12-09-client-navigation-design.md`) make the open client visible and lead between its pages.

Known limits: the peer-screen ticks are not saved yet, they need new Valuation query fields; a Use for client link
opened in a new tab (middle or cmd-click) may start without the open client, because a new tab usually has no stored
client, and then it does not record `from=industries` either, because the click handler that stores the client does not
run. A client stored by a tab whose logout did not run (a closed tab, an expired session) stays until the tab closes.

## Alternatives considered

Storing clients on the server (needs a store; the server stays stateless); XMP metadata (meant for short fields, often
stripped); an incremental PDF update to keep signatures (not needed, few libraries can); sending the client by POST to
keep it out of URLs (every client page would need JavaScript to load).
