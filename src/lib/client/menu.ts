// src/lib/client/menu.ts
// The Client menu: the open client's name and its three pages (docs/superpowers/specs/2026-12-09-client-navigation-design.md).
// Pure. ClientMenu.svelte draws it in the browser from the tab's stored client; the Client page draws it on the server
// from its own address.
import type { MenuItem } from '../company-menu';
import { VALUATION_PATH } from '../valuation/nav';
import { clientName, clientPageHref, unsaved, valuationPageHref, type StoredClient } from './session';
import { CLIENT_PATH } from './view';

export const INDUSTRIES_PATH = '/industries';
export const NO_INDUSTRY = 'Choose an industry on Valuation first';

export interface ClientMenuView {
	readonly heading: string;
	readonly unsaved: boolean;
	readonly items: readonly MenuItem[];
}

/** Industries with the client's industry selected, through the `industry` parameter it already reads; null without one. */
export function industriesHref(client: StoredClient): string | null {
	const industries = new URLSearchParams(client.query).getAll('industry').filter((i) => i !== '');
	if (industries.length === 0) return null;
	return `${INDUSTRIES_PATH}?${new URLSearchParams(industries.map((i) => ['industry', i])).toString()}`;
}

function industryItem(client: StoredClient, current: boolean): MenuItem {
	const href = industriesHref(client);
	return href === null
		? { href: INDUSTRIES_PATH, label: 'Industry', current, disabled: NO_INDUSTRY }
		: { href, label: 'Industry', current };
}

/** The menu for the client open in the tab, with the item for `pathname` marked; undefined with no client open. */
export function clientMenu(stored: StoredClient | null, pathname: string): ClientMenuView | undefined {
	if (stored === null) return undefined;
	return {
		heading: clientName(stored) ?? 'Client',
		unsaved: unsaved(stored),
		items: [
			{ href: clientPageHref(stored), label: 'Overview', current: pathname === CLIENT_PATH },
			{ href: valuationPageHref(stored), label: 'Valuation', current: pathname === VALUATION_PATH },
			industryItem(stored, pathname === INDUSTRIES_PATH)
		]
	};
}
