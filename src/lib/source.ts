import type { Period } from './financials-nav';

/**
 * The standard models (#230): what a view can ask a data source for, with one data shape each (`source-data.ts`,
 * `insight.ts`), whichever source serves it. A provider below lists the models it serves; the server binds a fetcher
 * to each (`server/providers/`), and a type there makes the two lists match exactly.
 */
export const MODELS = [
	'statement',
	'profile',
	'prices',
	'news',
	'ratios',
	'estimates',
	'priceTarget',
	'earnings',
	'peers',
	'supplyChain',
	'fairValue',
	'quality'
] as const;
export type Model = (typeof MODELS)[number];

/**
 * The data sources as providers, after OpenBB's provider extensions (#230). `label` is the short name in the UI, `name`
 * the full one in messages, `keyName` the environment variable holding the API key (Yahoo needs none), `usOnly` that
 * it serves US listings only, and `models` what it serves. Everything else about a source's offer is derived from
 * this: the side menu, the "only available from" messages and the sources offered for a ticker. It lives here, not
 * on the server, because the side menu and the source switch also run in the browser.
 */
export const PROVIDERS = [
	{
		id: 'fmp',
		label: 'FMP',
		name: 'Financial Modeling Prep',
		website: 'https://site.financialmodelingprep.com/',
		keyName: 'FMP_API_KEY',
		usOnly: true,
		models: ['statement', 'profile', 'prices', 'news', 'ratios', 'estimates', 'priceTarget', 'earnings', 'peers']
	},
	{
		id: 'yahoo',
		label: 'Yahoo Finance',
		name: 'Yahoo Finance',
		website: 'https://finance.yahoo.com/',
		keyName: null,
		usOnly: false,
		models: ['statement', 'profile', 'prices', 'news']
	},
	{
		id: 'eulerpool',
		label: 'Eulerpool',
		name: 'Eulerpool',
		website: 'https://eulerpool.com/',
		keyName: 'EULERPOOL_API_KEY',
		usOnly: false,
		models: ['statement', 'profile', 'prices', 'supplyChain', 'fairValue', 'quality']
	}
] as const satisfies readonly {
	readonly id: string;
	readonly label: string;
	readonly name: string;
	readonly website: string;
	readonly keyName: string | null;
	readonly usOnly: boolean;
	readonly models: readonly Model[];
}[];
export type Provider = (typeof PROVIDERS)[number];
export type Source = Provider['id'];
/** The models a source serves, as a type: what its server binding must implement, no more and no less. */
export type ModelsOf<S extends Source> = Extract<Provider, { readonly id: S }>['models'][number];

/** The providers under their older name: the sources a view can be shown from. */
export const SOURCES = PROVIDERS;

const providerOf = (source: Source): Provider => PROVIDERS.find((p) => p.id === source) ?? PROVIDERS[0];
/**
 * Whether FMP is asked for trailing-twelve-month figures. It is false because the FMP plan this app runs on has
 * no TTM endpoints; set it to true if the plan changes. It is a constant, not an environment variable, because
 * `periodAvailable` also runs in the browser (the period toggle), where private environment variables do not exist.
 */
export const FMP_SUPPORTS_TTM = false;

/** Whether the source serves the model. */
export const sourceCan = (source: Source, model: Model): boolean =>
	(providerOf(source).models as readonly Model[]).includes(model);

/** The providers that serve a model, in the order of `PROVIDERS`. */
export const providersOf = (model: Model): readonly Provider[] =>
	PROVIDERS.filter((p) => (p.models as readonly Model[]).includes(model));

/** The full name of the source, for messages ("Financial Modeling Prep"). */
export const sourceName = (source: Source): string => providerOf(source).name;

/** "a", "a or b", "a, b or c". */
const orList = (items: readonly string[]): string =>
	items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} or ${items.at(-1) ?? ''}`;

/**
 * What a view says when `source` does not serve the model it needs: who does, and what to choose. `what` names the
 * data, with its verb ("Ratios are", "Company news is").
 */
export function notOfferedMessage(what: string, model: Model, source: Source): string {
	const others = providersOf(model).filter((p) => p.id !== source);
	if (others.length === 0) return `${what} not available from ${sourceName(source)}.`;
	const usOnly = others.every((p) => p.usOnly);
	return `${what} only available from ${orList(others.map((p) => p.name))}, not ${sourceName(source)}. Choose ${orList(
		others.map((p) => p.label)
	)}${usOnly ? ' for a US ticker' : ''}.`;
}
export const sourceLabel = (source: Source): string => providerOf(source).label;

/** The environment variable that holds the source's API key, or null for a source without one. */
export const sourceKeyName = (source: Source): string | null => providerOf(source).keyName;

export function parseSource(raw: string | null): Source | undefined {
	return SOURCES.find((s) => s.id === raw)?.id;
}

/** A ticker without a dot is a US listing; share classes use a dash (BRK-B), so a dot means an exchange suffix (ABN.AS). */
export function isUsListing(symbol: string): boolean {
	return !symbol.includes('.');
}

/**
 * The one source that serves a view. Eulerpool serves any ticker, but only when it is asked for. Otherwise non-US
 * tickers are Yahoo only, and US tickers use the request or FMP.
 */
export function resolveSource(requested: Source | undefined, symbol: string): Source {
	if (requested === 'eulerpool') return 'eulerpool';
	if (!isUsListing(symbol)) return 'yahoo';
	return requested ?? 'fmp';
}

/** Eulerpool has no annual-style TTM: its trailing figures come in mixed units, so only annual statements are offered. */
export function periodAvailable(source: Source, period: Period): boolean {
	return period === 'annual' || source === 'yahoo' || (source === 'fmp' && FMP_SUPPORTS_TTM);
}

export function effectivePeriod(source: Source, period: Period): Period {
	return periodAvailable(source, period) ? period : 'annual';
}

/** The sources a ticker can be shown from: a US-only provider (FMP) serves US listings only. */
export const offeredSources = (symbol: string): readonly Provider[] =>
	isUsListing(symbol) ? PROVIDERS : PROVIDERS.filter((p) => !p.usOnly);
