import type { Profile } from './source-data';

/** What the heading of a company page needs from the profile. */
export interface Identity {
	readonly name: string;
	/** The exchange's short name, or null when the source gives none. */
	readonly exchange: string | null;
}

/** The name and short exchange from a profile; null without a name, so the heading falls back to the ticker. */
export function identityOf(profile: Pick<Profile, 'name' | 'exchangeShort'> | null): Identity | null {
	const name = profile?.name?.trim();
	if (!name) return null;
	const exchange = profile?.exchangeShort?.trim();
	return { name, exchange: exchange ? exchange : null };
}

/**
 * The heading of a company page: "International Business Machines Corporation (NYSE:IBM)", "SAP SE (SAP.DE)" when
 * the source has no exchange, or the ticker alone when the name is unknown. `symbol` '' (a private company) gives the
 * name alone.
 */
export function companyHeading(symbol: string, identity: Identity | null): string {
	if (!identity) return symbol;
	if (!symbol) return identity.name;
	return `${identity.name} (${identity.exchange ? `${identity.exchange}:` : ''}${symbol})`;
}
