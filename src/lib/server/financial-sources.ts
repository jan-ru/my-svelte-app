// The fetchers behind /financials: the shape of one source's set for the views, built from the provider registry
// (#230), and the choice of set and key for a source. I/O wiring only; the tab loaders are in financials.ts.
import { MODELS, type Model, type Source } from '../source';
import type {
	NewsFetcher,
	PeersFetcher,
	PriceTargetFetcher,
	PricesFetcher,
	ProfileFetcher,
	RatiosFetcher,
	StatementFetcher,
	SupplyChainFetcher
} from './providers/models';
import { MODEL_TTL_MS, registry } from './providers/registry';

export type {
	NewsFetcher,
	PeersFetcher,
	PriceTargetFetcher,
	PricesFetcher,
	ProfileFetcher,
	RatiosFetcher,
	StatementFetcher,
	SupplyChainFetcher
} from './providers/models';

/** One complete set of fetchers per source for the Financials views; a view uses exactly one set. */
export interface SourceFetchers {
	statement: StatementFetcher;
	profile: ProfileFetcher;
	prices: PricesFetcher;
	/** Absent for a source that does not serve the model (`PROVIDERS`); the view then says who does. */
	news?: NewsFetcher;
	ratios?: RatiosFetcher;
	estimates?: RatiosFetcher;
	priceTarget?: PriceTargetFetcher;
	earnings?: RatiosFetcher;
	peers?: PeersFetcher;
	supplyChain?: SupplyChainFetcher;
}

/** The models the Financials views use: all but Eulerpool's fair value and quality score, which `insight.ts` loads. */
export const VIEW_MODELS: readonly Model[] = MODELS.filter((m) => m !== 'fairValue' && m !== 'quality');

export const PROFILE_TTL_MS = MODEL_TTL_MS.profile;
export const NEWS_TTL_MS = MODEL_TTL_MS.news;
export const PRICES_TTL_MS = MODEL_TTL_MS.prices;

/** A source's registered fetchers, limited to the view models. */
function viewFetchers(fetchers: Readonly<Partial<Record<Model, unknown>>>): SourceFetchers {
	return Object.fromEntries(
		VIEW_MODELS.flatMap((m) => (fetchers[m] === undefined ? [] : [[m, fetchers[m]]]))
	) as unknown as SourceFetchers;
}

/** Everything FMP serves. Tests replace single members through `loadFinancials({ fmp })`. */
export const fmpFetchers: SourceFetchers = viewFetchers(registry.fmp);
/** Everything Yahoo serves. */
export const yahooFetchers: SourceFetchers = viewFetchers(registry.yahoo);
/** Everything Eulerpool serves to the views. */
export const eulerpoolFetchers: SourceFetchers = viewFetchers(registry.eulerpool);

export const cachedFetcher: StatementFetcher = registry.fmp.statement;
export const cachedProfile: ProfileFetcher = registry.fmp.profile;
export const cachedNews: NewsFetcher = registry.fmp.news;
export const cachedPrices: PricesFetcher = registry.fmp.prices;

const BY_SOURCE: Readonly<Record<Source, SourceFetchers>> = {
	fmp: fmpFetchers,
	yahoo: yahooFetchers,
	eulerpool: eulerpoolFetchers
};

/** The fetchers of a source, with single members replaced (tests inject these). */
export function fetchersOf(
	source: Source,
	overrides: Partial<Record<Source, Partial<SourceFetchers>>> = {}
): SourceFetchers {
	return { ...BY_SOURCE[source], ...overrides[source] };
}

/** The API key a source needs, or an empty string for a source without one. */
export function keyOf(
	source: Source,
	keys: { readonly fmp?: string | undefined; readonly eulerpool?: string | undefined }
): string {
	return source === 'fmp' ? (keys.fmp ?? '') : source === 'eulerpool' ? (keys.eulerpool ?? '') : '';
}
