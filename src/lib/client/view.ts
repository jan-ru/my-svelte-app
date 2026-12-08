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

/** The Client page's query for a client: the Valuation query plus `from`. */
export const clientQuery = (nav: ValuationNav, from: IndustryFrom | null): string => {
	const query = valuationHref(nav).split('?')[1] ?? '';
	return from ? `${query}&from=${from}` : query;
};

/** The Client page with this client open. */
export const clientHref = (nav: ValuationNav, from: IndustryFrom | null): string =>
	`${CLIENT_PATH}?${clientQuery(nav, from)}`;

/** The Open form's action: a refused upload comes back to the same client. */
export const openAction = (nav: ValuationNav, from: IndustryFrom | null): string => `?/open&${clientQuery(nav, from)}`;

export const parseIndustryFrom = (raw: string | null): IndustryFrom | null =>
	raw === 'kvk' || raw === 'industries' ? raw : null;

/** The KvK number of the case in an address (the Open action's redirect), or null when it has none. */
export function caseKvkOf(location: string): string | null {
	const url = new URL(location, 'http://client.invalid');
	return decodeCase(url.searchParams.get('case'))?.kvk ?? null;
}
