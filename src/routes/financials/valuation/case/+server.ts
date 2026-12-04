import { error } from '@sveltejs/kit';
import companies from '#lib/data/companies.json';
import crosswalk from '#lib/data/crosswalk.json';
import type { CompanyData } from '#lib/companies';
import type { Crosswalk } from '#lib/crosswalk';
import { caseFileText, caseView } from '#lib/valuation/case-view';
import { countrySetView, regionLabel } from '#lib/valuation/country-set';
import { parseValuationNav } from '#lib/valuation/nav';
import type { RequestHandler } from './$types';

const companyData: CompanyData = companies;
const crosswalkData: Crosswalk = crosswalk;

/**
 * The case file (#203): the current case as Markdown, for the valuation file. Built from the page's query alone, so
 * nothing is stored; for logged-in visitors only, like the rest of /financials, and never cached.
 */
export const GET: RequestHandler = ({ locals, url }) => {
	if (!locals.authed) error(401, 'Log in to download the case.');
	// the sector is checked against the Damodaran names the classification reaches, not the live industry list
	const industry = url.searchParams.get('industry');
	const nav = parseValuationNav(url.searchParams, industry ? [industry] : [], companyData.countries);
	if (!nav.case) error(400, 'There is no case to download.');
	const view = caseView(crosswalkData, nav.case, { sbi: nav.sbi, industry: nav.industry, why: nav.why });
	const set = countrySetView(companyData, nav, null);
	const text = caseFileText({
		extract: nav.case,
		view,
		industry: nav.industry,
		why: nav.why,
		region: regionLabel(nav.region),
		countrySet: set.custom ? `${set.label} (${set.countries.join(', ')})` : set.label,
		date: new Date().toISOString().slice(0, 10),
		generated: crosswalkData.generated
	});
	return new Response(text, {
		headers: {
			'content-type': 'text/markdown; charset=utf-8',
			'content-disposition': `attachment; filename="case-${nav.case.kvk}.md"`,
			'cache-control': 'private, no-store'
		}
	});
};
