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
	clientHref(
		startCase(crosswalkData, extract, parseValuationNav(new URLSearchParams(), [], companyData.countries)),
		'kvk'
	);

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
