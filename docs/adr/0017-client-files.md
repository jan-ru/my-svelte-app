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
