# Sign in with Google and the session

Paths: `src/routes/login/`, `src/lib/server/session.ts`, `src/lib/server/google.ts`, `src/lib/return-path.ts`,
`src/hooks.server.ts`, `src/lib/components/LoginForm.svelte`, `src/lib/components/LoginPrompt.svelte`

- **Date:** 2026-12-09
- **Status:** written after the fact; describes the code as it is at release 2026.12.09
- **Issues:** #133 (Sign in with Google, built in #180), #85 (one login page for every "Log in" link), #223 (login events)
- **Decision record:** ADR-014. The design written before the build is
  `docs/superpowers/specs/2026-11-26-google-sign-in-design.md`; "Where the code moved" below lists the differences.
  Which pages a signed-in person may use is `docs/superpowers/specs/2026-12-08-page-access-design.md` and is not
  repeated here.

## Goal

Let named people log in with their own Google account, and nobody else. A login gives a signed session cookie. The
session makes the public pages interactive (ADR-003) and opens the pages that page access grants. The code uses Web
standards only (Web Crypto, `oauth4webapi`), so it runs on Vercel, Cloudflare Workers and a Node server.

## Decisions

| Question | Decision |
|---|---|
| Login methods | Google only (OpenID Connect, authorization code with PKCE, scopes `openid email`). No password. |
| Who gets in | A Google account whose address Google has verified and that is on `ALLOWED_EMAILS`. |
| The list | Exact addresses, comma-separated, lower-cased, in the host's environment. Never committed. No domains. |
| When the list is checked | At sign-in, and again in `hooks.server.ts` on every request. |
| The session | A cookie signed with `SESSION_SECRET` (HMAC-SHA256, Web Crypto) that holds the address and an expiry. 7 days. |
| Previews | No login. Google needs every callback URL registered, and each preview has a new one. |
| Logs | A short keyed hash of the address (`user_hash`), never the address. |
| Where to return to | An allow-list of local paths (`RETURN_PATHS`), so `from` cannot become an open redirect. |

## The sign-in flow

`signInConfig` (`session.ts`) returns the settings only when `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`,
`SESSION_SECRET` are set and `ALLOWED_EMAILS` holds at least one valid address. Otherwise it returns null: sign-in is
"not configured", which is the case on every preview. All three routes below send `Cache-Control: private, no-store`.

- **`/login`** (`+page.server.ts`, `+page.svelte`, `LoginForm.svelte`). The load reads `from` through `returnPath` and an
  `error` of `denied` or `failed` (anything else is dropped). A signed-in visitor is redirected (303) to `from` or `/`,
  and gets the bypass cookie back first if it is missing. Otherwise the page shows a "Sign in with Google" link to
  `/login/google?from=<path>` (a full page load), or "Logging in is only available on the production site." when not
  configured, plus one note per error: "This Google account has no access." and "Signing in did not work. Try again."
  The note never names the address. A "Back without logging in" link shows when `from` is set.
- **`/login/google`** (`+server.ts`). When not configured it redirects to `/login`. Otherwise `newPending` makes a random
  `state`, `nonce` and PKCE code verifier, and keeps the checked `from`. They go into the cookie `fin_oauth`: signed with
  label `oauth`, HTTP-only, `sameSite=lax`, path `/login/google`, valid 10 minutes. The browser is redirected (303) to
  Google's authorization endpoint (fixed in `google.ts`, no discovery request) with `response_type=code`, scope
  `openid email`, `prompt=select_account`, `state`, `nonce`, an S256 `code_challenge` and the `redirect_uri`
  `<origin>/login/google/callback`, built from the request's own origin. SvelteKit 3 needs the Google origin listed in
  `redirect(..., { external })`.
- **`/login/google/callback`** (`callback/+server.ts`). Not configured: redirect to `/login`. Otherwise:
  1. `readOAuthCookie` verifies `fin_oauth` (signature, label, expiry, shape; `from` is passed through `returnPath`
     again), and the cookie is deleted whatever happens next, so it is used once. No valid cookie: log
     `reason=cookie`, redirect to `/login?error=failed`.
  2. `finishSignIn` checks the returned `state` (`validateAuthResponse`), turns an error from Google into a reason,
     exchanges the code with the PKCE verifier and the client secret (10 second timeout), and has `oauth4webapi` check the
     ID token's issuer, audience, expiry and nonce. The token comes straight from Google's token endpoint over TLS, so
     its signature is not checked (OpenID Connect Core 3.1.3.7). It returns the lower-cased `email` only when
     `email_verified` is true. The reasons are `state`, `google`, `exchange` and `unverified`. Tokens and Google's text
     are dropped here; only the address leaves the module.
  3. `state`, `google`, `exchange`: redirect to `/login?error=failed`. `unverified`: redirect to `/login?error=denied`.
  4. An address not on the list: no session, log `outcome=refused`, redirect to `/login?error=denied`.
  5. An address on the list: set the session cookie and, when `ISR_BYPASS_TOKEN` is usable, the bypass cookie; delete the
     legacy session cookie on path `/financials`; log `outcome=allowed`; redirect (303) to `from` or `/`.

## The session (`session.ts`)

- `SESSION_COOKIE` is `fin_session` with the value `<expiresMs>.<email in base64url>.<signature>`. The signature is
  HMAC-SHA256 under `SESSION_SECRET` over `session:<expiresMs>.<email>`, so both are signed. The address is stored
  lower-cased. The lifetime `SESSION_MS` is 7 days. Options (`sessionCookieOptions` in `access.ts`): path `/`, HTTP-only,
  `sameSite=lax`, `maxAge` of 7 days.
- `verifySession(value, secret, allowed, now)` returns the address, or null when the value is missing, the secret is
  empty, the signature or format is wrong (the old two-part format fails), the expiry has passed, or the address is not
  in `allowed`. Signatures are compared in constant time (`safeEqual`).
- `sign` and `unsign` take a label. The session uses `session`, the OAuth cookie `oauth`, and the log hash `log`, so one
  signed value cannot pass for another.
- `parseAllowed` splits on commas, trims, lower-cases, and keeps an entry only if it is one `local@domain` with no
  space or comma. Unset or empty gives an empty set and nobody can log in (fails closed). `isAllowed` compares
  lower-cased.
- `userHash(email, secret)` is the first 8 hex characters of HMAC-SHA256 over `log:<lower-cased address>`. The
  maintainer matches a hash to a person by computing it with the production secret.
- Changing `SESSION_SECRET` ends every session and changes every hash. Logout does not revoke a copied cookie.

## Hooks (`src/hooks.server.ts`)

On every request `handle` parses `ALLOWED_EMAILS` and calls `verifySession` with `SESSION_SECRET` (an unset secret is the
empty string, so nobody is signed in). An address removed from the list loses its session at the next request after the
redeploy. The address then goes to page access (ADR-015), which sets `locals.authed` (signed in and may use this page),
`denied`, `admin` and `mayUseClient`. Hooks only read cookies; they never set one.

`locals.interactive` is `isInteractive(authed, bypassCookie, ISR_BYPASS_TOKEN)` (`access.ts`) and is false for a
revalidation request (`x-prerender-revalidate`), which always gets the anonymous view:

- not authed: not interactive;
- authed and a usable token (32 characters or more): interactive only when the `__prerender_bypass` cookie equals the
  token (`safeEqual`);
- authed and no usable token: interactive (ISR is then off).

Hooks add `Cache-Control: private, no-store` when the request is interactive, on `/financials` and `/settings`, and
whenever there is no usable token. The security headers are set on every response. The caching rules themselves
(`pageParams`, `ISR_ALLOW_QUERY`, `isrConfig`) belong to ADR-003 and are not part of this feature.

## Cookies set and cleared

| Cookie | Set by | Cleared by |
|---|---|---|
| `fin_oauth` (path `/login/google`) | `/login/google` | the callback, always |
| `fin_session` (path `/`) | the callback | the `logout` action |
| `fin_session` (path `/financials`, the old scope) | nobody | the callback and the `logout` action |
| `__prerender_bypass` (path `/`) | the callback; `/login`, `/financials` and Valuation give it back to a signed-in browser that lost it (`bypassToRestore`) | the `logout` action |

The `logout` action of `/login` deletes the session (both paths) and the bypass cookie, then redirects (303) to `from` or `/`.

## Return paths (`src/lib/return-path.ts`)

- `RETURN_PATHS` lists the local pages a login or logout may return to: `/`, `/classification`, `/companies`,
  `/countries`, `/industries`, `/about`, `/financials`, `/financials/valuation`, `/financials/client`.
- `returnPath(raw)` returns the path and its query string, or null. It refuses a value that is empty, longer than 2048
  characters, does not start with `/`, starts with `//`, holds a backslash, resolves to another origin, or names a path
  not in the list. A fragment is dropped.
- `loginHref(from)` is `/login` or `/login?from=<encoded>`. `logoutAction(from)` is `/login?/logout` or
  `/login?/logout&from=<encoded>`. Every "Log in" link and logout form uses them. `LoginPrompt.svelte` is the shared
  note "Log in ..." that links through `loginHref`, with a full load because `/login` may only restore a cookie and
  redirect back.
- A new page that offers a login adds its path to `RETURN_PATHS`.

## Environment

All in `src/env.ts`, optional, and read only in `hooks.server.ts`, `src/routes/login/` and `src/routes/financials/`
(plus the four build-time `ISR_BYPASS_TOKEN` reads in public routes).

| Variable | Use |
|---|---|
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | The OAuth client. Production only. |
| `ALLOWED_EMAILS` | The permitted addresses. Production only. |
| `SESSION_SECRET` | Signs the session and `fin_oauth`, and keys `userHash`. Production and Preview. |
| `ISR_BYPASS_TOKEN` | Also Vercel's revalidation secret. Build and runtime must see the same value; rotate it with `SESSION_SECRET` and redeploy. |

Previews have no Google values, so `/login` says logging in is only available on the production site and
`/login/google` redirects back to it. The callbacks registered with Google are the production one and
`http://localhost:5173/login/google/callback`; another host registers its own.

## Logging

One event, `login` (`EVENTS` in `events.ts`), with `outcome` (`allowed`, `refused`, `failed`), `reason` for a failure
(`cookie`, `state`, `google`, `exchange`, `unverified`) and `user_hash` once the address is known. Level `info` for
allowed, `warn` otherwise. No address, token, URL or Google text is logged.

## Where the code moved from the 2026-11-26 design

- Google's authorization URL also carries `prompt=select_account`, so the account chooser shows every time and switching
  accounts needs no Google sign-out.
- Log lines are structured events (`login` with `outcome`, `reason`, `user_hash`), not `login allowed user=<hash>`
  (#223).
- An address Google has not verified redirects to `/login?error=denied` ("no access"), though it is logged as a failed
  login with `reason=unverified`. The design did not say which message it gets.
- `locals.authed` is no longer "has a valid session on the list". After ADR-015 it means signed in and allowed this
  page; `denied` and `admin` say why not.
- `LoginPrompt.svelte` exists as the shared "Log in" note (the design only named `LoginForm.svelte`).
- The callback checks `isAllowed` itself after `finishSignIn`, as well as hooks on later requests.
- `docs/configuration.md` puts `SESSION_SECRET` on Production and Preview; the design put the three Google variables and
  the list on Production only, which is unchanged.

## Testing

Vitest, no network, with `oauth4webapi`'s calls going through an injectable `fetch` and the route tests through a
fake `finishSignIn`. `session.test.ts` covers the signed values, the list and the hash. `google.test.ts` covers the
authorization URL and the exchange. `login/google/server.test.ts` covers the start and callback routes.
`login/page.server.test.ts` covers the page and logout. `login-views.test.ts` covers the two components.
`return-path.test.ts` covers the allow-list. `hooks.server.test.ts` and `access.test.ts` cover the session in hooks and
`isInteractive`. The Playwright server gets test-only Google values, so `/login` offers the sign-in and `/login/google`
redirects to Google without being followed; the e2e tests log in with a signed session cookie.

## Out of scope

- Which pages a person may use, admins and `/settings`: `docs/superpowers/specs/2026-12-08-page-access-design.md`.
- ISR, `pageParams` and the public/interactive split: ADR-003.
- A login on previews, domains or groups in the list, other providers, a shared store for the list, and revoking one
  session before `SESSION_SECRET` changes.

## Behaviour

Each statement cites the Vitest tests that prove it (jan-ru/control-tower ADR-0016), as `file::describe::test`.

- A session cookie is valid for 7 days, holds the lower-cased address and returns it only for the same secret, an
  unchanged address and expiry, and a time before the expiry.
  `src/lib/server/session.test.ts::sessions::returns the address of a fresh session on the list`
  `src/lib/server/session.test.ts::sessions::expires after SESSION_MS`
  `src/lib/server/session.test.ts::sessions::rejects another secret, a changed address and a changed expiry`
- A session in the old two-part format, or a malformed one, is rejected, and so is any session without a secret.
  `src/lib/server/session.test.ts::sessions::rejects the old two-part format and malformed values`
  `src/lib/server/session.test.ts::sessions::fails closed without a secret`
- A session ends when its address is taken off the list.
  `src/lib/server/session.test.ts::sessions::ends when the address is taken off the list`
  `src/hooks.server.test.ts::handle::ends the session of an address taken off the list`
- A signed value is returned only for the same secret and label, and the OAuth cookie and the session cannot pass for
  each other.
  `src/lib/server/session.test.ts::sign and unsign::returns the data only for the same secret and label`
  `src/lib/server/session.test.ts::the OAuth cookie::cannot pass for a session, nor a session for it`
- Signatures are compared in constant time, and base64url values round-trip UTF-8 and refuse other text.
  `src/lib/server/session.test.ts::safeEqual::is true only for equal strings`
  `src/lib/server/session.test.ts::base64url::round-trips UTF-8 text without padding or + and /`
  `src/lib/server/session.test.ts::base64url::refuses what is not base64url`
- The permitted list keeps exact addresses, lower-cased and trimmed, drops anything that is not one address, and is
  empty when unset, so nobody gets in.
  `src/lib/server/session.test.ts::parseAllowed::keeps exact addresses, lower-cased and trimmed`
  `src/lib/server/session.test.ts::parseAllowed::drops entries that are not one address`
  `src/lib/server/session.test.ts::parseAllowed::is empty when unset or empty`
  `src/lib/server/session.test.ts::parseAllowed::isAllowed compares lower-cased`
- Sign-in is configured only when the Google values, the secret and at least one valid address are all set.
  `src/lib/server/session.test.ts::signInConfig::is the config when everything is set`
  `src/lib/server/session.test.ts::signInConfig::is null when the list holds no valid address`
- The pending sign-in cookie lasts 10 minutes, is signed, and re-checks `from` against the allow-list; a tampered or
  foreign value is refused.
  `src/lib/server/session.test.ts::the OAuth cookie::round-trips within OAUTH_MS`
  `src/lib/server/session.test.ts::the OAuth cookie::re-checks from against the allow-list`
  `src/lib/server/session.test.ts::the OAuth cookie::rejects a tampered or foreign value`
- The log hash is 8 hex characters, stable, case-insensitive and keyed by the secret.
  `src/lib/server/session.test.ts::userHash::is 8 hex characters, stable, case-insensitive, and keyed`
- `/login/google` asks Google for a code with PKCE (S256), state, nonce, only `openid email` and an account chooser, and
  every sign-in gets a new state, nonce and verifier.
  `src/lib/server/google.test.ts::authorizationUrl::asks Google for a code with PKCE, state, nonce and only openid email`
  `src/lib/server/google.test.ts::authorizationUrl::makes a new state, nonce and verifier each time`
- `/login/google` stores the pending sign-in in a cookie and redirects to Google, drops a `from` outside the allow-list,
  and is never cached.
  `src/routes/login/google/server.test.ts::GET /login/google::stores the pending sign-in and sends the browser to Google`
  `src/routes/login/google/server.test.ts::GET /login/google::drops a from outside the allow-list`
  `src/routes/login/google/server.test.ts::GET /login/google::is never cached`
- Where sign-in is not configured (every preview), `/login/google` and its callback redirect to `/login`, and the
  callback never asks Google.
  `src/routes/login/google/server.test.ts::GET /login/google::goes back to /login when sign-in is not configured here`
  `src/routes/login/google/server.test.ts::GET /login/google/callback::goes back to /login when sign-in is not configured here`
- The callback returns the lower-cased address only for a matching state, a good exchange and a nonce Google confirms; a
  wrong state, an error from Google, a wrong nonce, a failed exchange and an unverified or missing address all fail.
  `src/lib/server/google.test.ts::finishSignIn::returns the verified address, lower-cased`
  `src/lib/server/google.test.ts::finishSignIn::refuses a wrong state without calling Google`
  `src/lib/server/google.test.ts::finishSignIn::reports an error Google sent back, such as a cancelled sign-in`
  `src/lib/server/google.test.ts::finishSignIn::refuses a wrong nonce, and a failed exchange`
  `src/lib/server/google.test.ts::finishSignIn::refuses an address Google has not verified, or none`
- An address on the list gets the session and bypass cookies, the pending cookie and the legacy session cookie are
  deleted, and the browser returns to `from`, or home without one.
  `src/routes/login/google/server.test.ts::GET /login/google/callback::logs in an address on the list and returns to from`
  `src/routes/login/google/server.test.ts::GET /login/google/callback::returns home when the pending sign-in had no from`
- An address not on the list, or one Google has not verified, gets no session and lands on `/login?error=denied`.
  `src/routes/login/google/server.test.ts::GET /login/google/callback::refuses an address not on the list, without a session`
  `src/routes/login/google/server.test.ts::GET /login/google/callback::refuses an address Google has not verified`
- A failed state check, an error from Google or a failed exchange gives no session and `/login?error=failed`, as does a
  missing pending cookie, which never reaches Google.
  `src/routes/login/google/server.test.ts::GET /login/google/callback::fails without the pending cookie, and never asks Google`
- The callback is never cached, and neither a log line nor a redirect holds the address; logs carry `user_hash` only.
  `src/routes/login/google/server.test.ts::GET /login/google/callback::is never cached`
  `src/routes/login/google/server.test.ts::GET /login/google/callback::never logs or redirects with the address`
- `/login` is private and uncached, offers the sign-in with an allow-listed `from`, drops any other `from`, passes only
  a known error, and says when sign-in is not configured.
  `src/routes/login/page.server.test.ts::load::is private and uncached, and offers the sign-in with an allow-listed from`
  `src/routes/login/page.server.test.ts::load::drops a from outside the allow-list, passes a known error and says when sign-in is not configured`
  `src/routes/login/page.server.test.ts::load::ignores an unknown error`
- A signed-in browser that lost its bypass cookie gets it back on `/login` and returns to `from`, or home without a
  usable one.
  `src/routes/login/page.server.test.ts::load::gives a logged-in browser without the bypass cookie its cookie back and returns it to from`
  `src/routes/login/page.server.test.ts::load::sends a logged-in browser home without a usable from`
- Logout deletes the session at both paths and the bypass cookie, and returns to an allow-listed `from` or home.
  `src/routes/login/page.server.test.ts::logout action::deletes the session at both paths and the bypass cookie, then returns to an allow-listed from`
  `src/routes/login/page.server.test.ts::logout action::falls back to the home page for an unknown from`
- The login form links to Google sign-in with the page to return to, or says sign-in is only on production with no link;
  the login prompt links through `loginHref`.
  `src/lib/components/login-views.test.ts::LoginForm::links to the Google sign-in with the page to return to, and back to it`
  `src/lib/components/login-views.test.ts::LoginForm::links to the plain sign-in without a page to return to`
  `src/lib/components/login-views.test.ts::LoginForm::says sign-in is only on production, with no link, where it is not configured`
  `src/lib/components/login-views.test.ts::LoginPrompt::links to the login page with the page to return to`
- `returnPath` accepts only the allow-listed local pages, keeps their query string, drops a fragment and rejects
  everything else; `loginHref` and `logoutAction` carry only such a page.
  `src/lib/return-path.test.ts::returnPath::accepts exactly the allow-listed local pages`
  `src/lib/return-path.test.ts::returnPath::keeps the query string of an allow-listed page`
  `src/lib/return-path.test.ts::returnPath::returns to the Client page with its client kept`
  `src/lib/return-path.test.ts::returnPath::drops a fragment`
  `src/lib/return-path.test.ts::returnPath::rejects everything else`
  `src/lib/return-path.test.ts::loginHref and logoutAction::carry an allow-listed page back`
  `src/lib/return-path.test.ts::loginHref and logoutAction::leave out anything else`
- Hooks fail closed without `SESSION_SECRET`: nobody is signed in.
  `src/hooks.server.test.ts::handle::fails closed without SESSION_SECRET`
- A session plus the matching bypass cookie is interactive and private; a session without it, or a bypass cookie
  without a session, stays anonymous; the session alone is enough when the cache is off.
  `src/hooks.server.test.ts::handle::treats a session plus the matching bypass cookie as interactive and private`
  `src/hooks.server.test.ts::handle::keeps a session without the bypass cookie anonymous and leaves the loader header`
  `src/hooks.server.test.ts::handle::ignores a forged bypass cookie without a session`
  `src/lib/server/access.test.ts::isInteractive::is never true without a session`
  `src/lib/server/access.test.ts::isInteractive::needs the matching bypass cookie when the cache is on`
  `src/lib/server/access.test.ts::isInteractive::follows the session alone when the cache is off`
- A request with `x-prerender-revalidate` always gets the anonymous view.
  `src/hooks.server.test.ts::handle::always renders the anonymous view for a revalidation request (C1)`
  `src/lib/server/access.test.ts::isRevalidation::detects the Vercel revalidation header`
- The bypass cookie is given back only to a signed-in browser that is not interactive and has a usable token, and the
  token needs at least 32 characters.
  `src/lib/server/access.test.ts::bypassToRestore::gives the token back to a logged-in browser that is not interactive`
  `src/lib/server/access.test.ts::bypassToRestore::gives nothing when anonymous, already interactive or without a usable token`
  `src/lib/server/access.test.ts::bypassToken::needs at least 32 characters`
- `/financials` is private and uncached with or without a session, and hooks set the security headers on every response.
  `src/hooks.server.test.ts::handle::is private and uncached on /financials, with or without a session`
  `src/hooks.server.test.ts::handle::sets the security headers`
- The session cookie is site-wide and the bypass cookie uses the name Vercel looks for.
  `src/lib/server/access.test.ts::cookie constants::uses the name Vercel looks for, and a site-wide session cookie`
- Logout clears the cookies in that browser only; a copied session cookie stays valid until it expires or
  `SESSION_SECRET` changes.
  `src/routes/login/page.server.test.ts::logout action::only deletes cookies: a copied session value stays valid until it expires or the secret changes`
  `src/lib/server/session.test.ts::sessions::expires after SESSION_MS`
  `src/lib/server/session.test.ts::sessions::rejects another secret, a changed address and a changed expiry`
- Previews have no login: the Google values are set for Production only (a host setting, not code), and without them
  sign-in is not configured, so the login page offers no link and the sign-in routes go back to `/login`.
  `src/lib/components/login-views.test.ts::LoginForm::says sign-in is only on production, with no link, where it is not configured`
  `src/routes/login/google/server.test.ts::GET /login/google::goes back to /login when sign-in is not configured here`
  `src/routes/login/google/server.test.ts::GET /login/google/callback::goes back to /login when sign-in is not configured here`
