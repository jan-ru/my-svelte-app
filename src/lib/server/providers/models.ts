// src/lib/server/providers/models.ts
// The standard models on the server (#230): the fetcher each model has, and a check of the data it returns. A
// provider's binding implements the fetchers of the models it declares in `PROVIDERS` (`../../source.ts`); the
// registry runs every result through the model's check, so a source whose parse drifts from the shape fails here,
// with a `SourceError` and no upstream text, rather than somewhere in a view. Pure, apart from the fetcher types.
import type { Period } from '../../financials-nav';
import type { FairValue, QualityScore } from '../../insight';
import type { Model, Source } from '../../source';
import type { Kind, NewsItem, Peer, PricePoint, PriceTarget, Profile, Statement, SupplyChain } from '../../source-data';

export type StatementFetcher = (kind: Kind, symbol: string, apiKey: string, period: Period) => Promise<Statement>;
/** Ratios, estimates and earnings all arrive in the shape of a statement. */
export type RatiosFetcher = (symbol: string, apiKey: string) => Promise<Statement>;
export type PriceTargetFetcher = (symbol: string, apiKey: string) => Promise<PriceTarget | null>;
export type PeersFetcher = (symbol: string, apiKey: string) => Promise<Peer[]>;
export type ProfileFetcher = (symbol: string, apiKey: string) => Promise<Profile | null>;
export type NewsFetcher = (symbol: string, apiKey: string) => Promise<NewsItem[]>;
export type PricesFetcher = (symbol: string, apiKey: string) => Promise<PricePoint[]>;
export type SupplyChainFetcher = (symbol: string, apiKey: string) => Promise<SupplyChain>;
export type FairValueFetcher = (symbol: string, apiKey: string) => Promise<FairValue | null>;
export type QualityFetcher = (symbol: string, apiKey: string) => Promise<QualityScore | null>;

/** The fetcher of each standard model. */
export interface ModelFetchers {
	readonly statement: StatementFetcher;
	readonly profile: ProfileFetcher;
	readonly prices: PricesFetcher;
	readonly news: NewsFetcher;
	readonly ratios: RatiosFetcher;
	readonly estimates: RatiosFetcher;
	readonly priceTarget: PriceTargetFetcher;
	readonly earnings: RatiosFetcher;
	readonly peers: PeersFetcher;
	readonly supplyChain: SupplyChainFetcher;
	readonly fairValue: FairValueFetcher;
	readonly quality: QualityFetcher;
}

/** What a provider's binding must be: a fetcher for each model it declares, and nothing else. */
export type ProviderBinding<S extends Source, M extends Model> = { readonly source: S } & {
	readonly fetchers: { readonly [K in M]: ModelFetchers[K] };
};

/** The snake_case name of a model in the events of #223 (`source_call`, `cache_lookup`). */
export const OPERATION = {
	statement: 'statement',
	profile: 'profile',
	prices: 'prices',
	news: 'news',
	ratios: 'ratios',
	estimates: 'estimates',
	priceTarget: 'price_target',
	earnings: 'earnings',
	peers: 'peers',
	supplyChain: 'supply_chain',
	fairValue: 'fair_value',
	quality: 'quality'
} as const satisfies Readonly<Record<Model, string>>;

const isRecord = (v: unknown): v is Readonly<Record<string, unknown>> =>
	typeof v === 'object' && v !== null && !Array.isArray(v);
const isNumberOrNull = (v: unknown): boolean => v === null || (typeof v === 'number' && Number.isFinite(v));
const isStringOrNull = (v: unknown): boolean => v === null || typeof v === 'string';
const isListOf = (v: unknown, item: (x: unknown) => boolean): boolean => Array.isArray(v) && v.every(item);
const nullOr = (check: (v: unknown) => boolean) => (v: unknown) => v === null || check(v);

const isStatement = (v: unknown): boolean =>
	isRecord(v) &&
	isListOf(v.lines, (l) => typeof l === 'string') &&
	isListOf(
		v.years,
		(y) =>
			isRecord(y) &&
			typeof y.fiscalYear === 'string' &&
			typeof y.date === 'string' &&
			isStringOrNull(y.currency) &&
			isRecord(y.values) &&
			Object.values(y.values).every(isNumberOrNull)
	);

const isProfile = (v: unknown): boolean =>
	isRecord(v) &&
	[
		'name',
		'exchange',
		'exchangeShort',
		'sector',
		'industry',
		'country',
		'ceo',
		'website',
		'ipoDate',
		'currency',
		'description'
	].every((k) => isStringOrNull(v[k])) &&
	['employees', 'price', 'marketCap', 'beta'].every((k) => isNumberOrNull(v[k]));

const isPricePoint = (v: unknown): boolean =>
	isRecord(v) && typeof v.date === 'string' && typeof v.close === 'number' && isNumberOrNull(v.volume);

const isNewsItem = (v: unknown): boolean =>
	isRecord(v) && typeof v.title === 'string' && isStringOrNull(v.url) && isStringOrNull(v.date);

const isPeer = (v: unknown): boolean =>
	isRecord(v) && typeof v.symbol === 'string' && isNumberOrNull(v.price) && isNumberOrNull(v.marketCap);

const isPriceTarget = (v: unknown): boolean =>
	isRecord(v) && ['consensus', 'median', 'high', 'low'].every((k) => isNumberOrNull(v[k]));

const isSupplyChain = (v: unknown): boolean =>
	isRecord(v) &&
	['total', 'suppliers', 'customers', 'both'].every((k) => typeof v[k] === 'number') &&
	isListOf(v.links, (l) => isRecord(l) && typeof l.symbol === 'string' && typeof l.name === 'string');

const isFairValue = (v: unknown): boolean =>
	isRecord(v) && typeof v.fairValue === 'number' && isNumberOrNull(v.upside) && isStringOrNull(v.currency);

const isQuality = (v: unknown): boolean => isRecord(v) && typeof v.score === 'number';

/** The check of each model's data: true when a value has the model's shape. */
export const MODEL_CHECKS: Readonly<Record<Model, (value: unknown) => boolean>> = {
	statement: isStatement,
	ratios: isStatement,
	estimates: isStatement,
	earnings: isStatement,
	profile: nullOr(isProfile),
	prices: (v) => isListOf(v, isPricePoint),
	news: (v) => isListOf(v, isNewsItem),
	peers: (v) => isListOf(v, isPeer),
	priceTarget: nullOr(isPriceTarget),
	supplyChain: isSupplyChain,
	fairValue: nullOr(isFairValue),
	quality: nullOr(isQuality)
};
