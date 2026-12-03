import { TABS, navHref, parseNav, tabAvailable, type Nav, type Tab } from './financials-nav';
import { resolveSource, sourceLabel, type Source } from './source';
import { valuationLink } from './valuation/nav';

export interface MenuItem {
	readonly href: string;
	readonly label: string;
	readonly current: boolean;
	/** Set when the item cannot be used, with the reason; the menu then shows it greyed out instead of as a link. */
	readonly disabled?: string;
}

/**
 * The side menu of the two company pages: the Financials tabs, then Valuation, all for the same ticker. `nav` keeps
 * the statement, period and source of the Financials page; without it the tabs open at their defaults. `source` is
 * the source asked for (the Valuation page has no `nav`); a tab the effective source cannot show is disabled with
 * the reason, and stays marked as current when it is the open one.
 */
export function companyMenu(o: {
	readonly symbol: string;
	readonly current: Tab | 'valuation';
	readonly nav?: Nav;
	readonly source?: Source;
}): readonly MenuItem[] {
	const base = o.nav ?? parseNav(new URLSearchParams());
	const asked = o.source ?? base.source;
	const effective = resolveSource(asked, o.symbol);
	const nav: Nav = asked ? { ...base, source: asked } : base;
	return [
		...TABS.map((t) => ({
			href: navHref({ ...nav, tab: t.id }, o.symbol),
			label: t.label,
			current: o.current === t.id,
			...(tabAvailable(effective, t.id) ? {} : { disabled: `Not provided by ${sourceLabel(effective)}` })
		})),
		{ href: valuationLink(o.symbol, asked), label: 'Valuation', current: o.current === 'valuation' }
	];
}
