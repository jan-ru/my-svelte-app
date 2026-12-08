import { ADMIN_EMAILS, ALLOWED_EMAILS, ISR_BYPASS_TOKEN, PAGE_ACCESS, SESSION_SECRET } from '$app/env/private';
import { SESSION_COOKIE, parseAllowed, verifySession } from '#lib/server/session';
import { BYPASS_COOKIE, bypassToken, isInteractive, isRevalidation } from '#lib/server/access';
import { SETTINGS_PATH, mayUse, parsePageAccess, routePathOf } from '#lib/server/page-access';
import { configureEvents, errorType, logEvent, requestIdOf, stackFrames } from '#lib/server/events';
import { getRequestEvent } from '$app/server';
import type { Handle, HandleServerError } from '@sveltejs/kit/hooks';

// Every event line carries the request it belongs to: its id and the route SvelteKit matched (never the raw URL, which
// can hold a ticker). Outside a request getRequestEvent throws, and the sink then adds nothing.
configureEvents({
	context: () => {
		const { locals, route } = getRequestEvent();
		return { request_id: locals.requestId, route: route.id };
	}
});

// The Client page's route, as in ACCESS_PAGES (page-access.ts); hooks do not import the client view module.
const CLIENT_ROUTE = '/financials/client';

export const handle: Handle = async ({ event, resolve }) => {
	event.locals.requestId = requestIdOf(event.request.headers);
	// Fails closed: with no SESSION_SECRET or an empty ALLOWED_EMAILS, nobody is logged in. An address taken off the
	// list ends its session at the next request after the redeploy (ADR-014).
	const allowed = parseAllowed(ALLOWED_EMAILS);
	const email = await verifySession(event.cookies.get(SESSION_COOKIE), SESSION_SECRET ?? '', allowed);
	// Which pages that person may use comes from ADMIN_EMAILS and PAGE_ACCESS, checked on every request (ADR-015),
	// against the route SvelteKit matched, never the raw URL (which it decodes before matching). A data request has
	// its page's route, so a page's data is covered by the page's permission.
	const admins = parseAllowed(ADMIN_EMAILS);
	const rules = parsePageAccess(PAGE_ACCESS);
	const { pathname } = event.url;
	const route = routePathOf(event.route.id);
	const permitted = email !== null && mayUse(email, route, admins, rules);
	event.locals.authed = permitted;
	event.locals.denied = email !== null && !permitted;
	event.locals.admin = email !== null && admins.has(email);
	// Use for client on /industries (and PR 4's top bar) needs to know this on other pages; the route is fixed, so the
	// raw URL plays no part
	event.locals.mayUseClient = email !== null && mayUse(email, CLIENT_ROUTE, admins, rules);
	if (event.locals.admin && route === SETTINGS_PATH) {
		event.locals.settings = { allowed: [...allowed].sort(), admins: [...admins].sort(), rules };
	}
	// A revalidation request regenerates the cached public copy, so it always gets the anonymous view.
	event.locals.interactive =
		!isRevalidation(event.request.headers) &&
		isInteractive(event.locals.authed, event.cookies.get(BYPASS_COOKIE), ISR_BYPASS_TOKEN);

	const response = await resolve(event);
	response.headers.set('X-Content-Type-Options', 'nosniff');
	response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
	response.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
	// Interactive pages are per person and /financials is always dynamic. Without a usable token ISR is off,
	// and a public header would still let the CDN cache by URL and show the anonymous copy to logged-in users.
	if (
		event.locals.interactive ||
		pathname.startsWith('/financials') ||
		route?.startsWith('/financials') === true ||
		route === SETTINGS_PATH ||
		pathname.startsWith(SETTINGS_PATH) ||
		!bypassToken(ISR_BYPASS_TOKEN)
	) {
		response.headers.set('Cache-Control', 'private, no-store');
	}
	return response;
};

/**
 * Unexpected errors are logged with a reference and the visitor gets only a generic message and that reference,
 * never the error text (which could hold an upstream URL). Expected and framework errors keep their safe message.
 */
export const handleError: HandleServerError = ({ kind, error, event }) => {
	if (kind !== 'unknown') return;
	const errorId = crypto.randomUUID();
	logEvent('error', 'unexpected_error', {
		error_id: errorId,
		method: event.request.method,
		error_type: errorType(error),
		stack: stackFrames(error)
	});
	return { message: 'Something went wrong.', errorId };
};
