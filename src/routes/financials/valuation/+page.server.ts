import {
	ALLOWED_EMAILS,
	EULERPOOL_API_KEY,
	FMP_API_KEY,
	GOOGLE_CLIENT_ID,
	GOOGLE_CLIENT_SECRET,
	ISR_BYPASS_TOKEN,
	SESSION_SECRET
} from '$app/env/private';
import { BYPASS_COOKIE, bypassToRestore, sessionCookieOptions } from '#lib/server/access';
import { signInConfig } from '#lib/server/session';
import { fail, redirect } from '@sveltejs/kit';
import { getIndustries } from '#lib/server/compare';
import { errorType, logEvent } from '#lib/server/events';
import { loadValuation } from '#lib/server/valuation';
import { MAX_UPLOAD_BYTES, readTemplate, uploadTooLarge } from '#lib/server/valuation-template';
import { MAX_KVK_BYTES, readKvkPdf } from '#lib/server/kvk-pdf';
import crosswalk from '#lib/data/crosswalk.json';
import type { Crosswalk } from '#lib/crosswalk';
import { caseView, defaultSbi } from '#lib/valuation/case-view';
import { encodeCase, MAX_CASE_ENCODED } from '#lib/valuation/case';
import { encodeCompany, MAX_ENCODED } from '#lib/valuation/company';
import { parseValuationNav, valuationHref } from '#lib/valuation/nav';
import companies from '#lib/data/companies.json';
import type { CompanyData } from '#lib/companies';
import { countrySetView } from '#lib/valuation/country-set';
import { peerScreen } from '#lib/valuation/peer-screen';
import type { Actions, PageServerLoad } from './$types';

const companyData: CompanyData = companies;
const crosswalkData: Crosswalk = crosswalk;

export const load: PageServerLoad = async ({ locals, url, setHeaders, cookies }) => {
	setHeaders({ 'cache-control': 'private, no-store' });
	// a logged-in browser that lost the bypass cookie gets it back here, so the public pages are interactive again
	const bypass = bypassToRestore(locals.authed, locals.interactive, ISR_BYPASS_TOKEN);
	if (bypass) cookies.set(BYPASS_COOKIE, bypass, sessionCookieOptions());
	// the industry list is only needed once someone can use the page
	const industries = locals.authed
		? await getIndustries().catch((error: unknown) => {
				logEvent('error', 'nyu_load_failed', { part: 'industry list', error_type: errorType(error) });
				return [];
			})
		: [];
	const nav = parseValuationNav(url.searchParams, industries, companyData.countries);
	const view = await loadValuation({
		authed: locals.authed,
		nav,
		rawSymbol: url.searchParams.get('symbol'),
		apiKey: FMP_API_KEY,
		eulerpoolKey: EULERPOOL_API_KEY
	});
	const countrySet = locals.authed
		? countrySetView(companyData, nav, view.state === 'ready' ? view.country : null)
		: null;
	return {
		configured:
			signInConfig({
				clientId: GOOGLE_CLIENT_ID,
				clientSecret: GOOGLE_CLIENT_SECRET,
				sessionSecret: SESSION_SECRET,
				allowed: ALLOWED_EMAILS
			}) !== null,
		denied: locals.denied,
		nav,
		industries,
		// the country list for the custom set and what the set covers; only for someone who can use the page
		countries: locals.authed ? companyData.countries.toSorted((a, b) => a.localeCompare(b)) : [],
		countrySet,
		// the sector and its neighbours by country of the set (#205); needs a chosen sector
		peerScreen:
			countrySet && nav.industry
				? peerScreen(companyData, nav.industry, countrySet.countries, countrySet.company?.country ?? null)
				: null,
		// case mode (#203): the extract's activities, the classes included and the sectors they lead to
		caseView:
			locals.authed && nav.case
				? caseView(crosswalkData, nav.case, { sbi: nav.sbi, industry: nav.industry, why: nav.why })
				: null,
		view
	};
};

export const actions: Actions = {
	/** Reads an uploaded template once and sends the figures on in the URL; the file itself is never stored. */
	upload: async ({ locals, request, url }) => {
		if (!locals.authed) return fail(401, { message: 'Log in to upload figures.' });
		if (uploadTooLarge(request.headers)) return fail(413, { message: 'That file is too large for a template.' });
		const file = (await request.formData()).get('file');
		if (!(file instanceof File) || file.size === 0)
			return fail(400, { message: 'Choose a filled-in template to upload.' });
		if (file.size > MAX_UPLOAD_BYTES) return fail(413, { message: 'That file is too large for a template.' });
		const result = readTemplate(new Uint8Array(await file.arrayBuffer()));
		if (!result.ok) return fail(400, { message: result.error });
		if (encodeCompany(result.figures).length > MAX_ENCODED)
			return fail(400, { message: 'The template holds too many figures.' });
		// industries are not known here; an industry in the query is kept as it was
		const industry = url.searchParams.get('industry');
		const nav = parseValuationNav(url.searchParams, industry ? [industry] : []);
		redirect(303, valuationHref({ ...nav, symbol: '', company: result.figures }));
	},
	/**
	 * Reads an uploaded KvK extract once (#203) and starts a case: the company name, KvK number and activities go into
	 * the URL, with the main activity's classes included and the sector they suggest. The file is never stored.
	 */
	kvk: async ({ locals, request, url }) => {
		if (!locals.authed) return fail(401, { message: 'Log in to start a case.' });
		const length = Number(request.headers.get('content-length') ?? '0');
		if (length > MAX_KVK_BYTES + 64 * 1024) return fail(413, { message: 'That file is too large for a KvK extract.' });
		const file = (await request.formData()).get('file');
		if (!(file instanceof File) || file.size === 0) return fail(400, { message: 'Choose a KvK extract to upload.' });
		const result = await readKvkPdf(new Uint8Array(await file.arrayBuffer()));
		if (!result.ok) return fail(400, { message: result.error });
		if (encodeCase(result.extract).length > MAX_CASE_ENCODED)
			return fail(400, { message: 'The extract lists too many activities.' });
		const view = caseView(crosswalkData, result.extract, { sbi: null, industry: null, why: '' });
		const nav = parseValuationNav(url.searchParams, [], companyData.countries);
		// a KvK extract is a Dutch business, so the case starts from Damodaran's European figures
		redirect(
			303,
			valuationHref({
				...nav,
				symbol: '',
				region: 'europe',
				case: result.extract,
				sbi: defaultSbi(crosswalkData, result.extract),
				why: '',
				industry: view.suggested
			})
		);
	}
};
