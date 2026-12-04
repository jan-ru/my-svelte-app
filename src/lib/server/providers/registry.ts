// src/lib/server/providers/registry.ts
// The providers' fetchers as the views use them (#230): each binding's fetchers with the model's shape check, a cache
// and the events of #223 (`sourceCall`). Plain functions over the three bindings; adding a source is a binding here
// and an entry in `PROVIDERS`.
import { sourceLabel, type Model, type ModelsOf, type Source } from '../../source';
import { sourceCall } from '../source-call';
import { SourceError } from '../source-error';
import { eulerpoolProvider } from './eulerpool';
import { fmpProvider } from './fmp';
import { MODEL_CHECKS, OPERATION, type ModelFetchers } from './models';
import { yahooProvider } from './yahoo';

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** How long a model's data is cached. News moves fastest; filings and estimates change slowly. */
export const MODEL_TTL_MS: Readonly<Record<Model, number>> = {
	statement: DAY_MS,
	profile: DAY_MS,
	prices: HOUR_MS,
	news: 15 * MINUTE_MS,
	ratios: DAY_MS,
	estimates: DAY_MS,
	priceTarget: DAY_MS,
	earnings: 6 * HOUR_MS,
	peers: DAY_MS,
	supplyChain: DAY_MS,
	fairValue: DAY_MS,
	quality: DAY_MS
};

/** Any model's fetcher, as the registry handles them alike. */
export type AnyFetcher = (...args: never[]) => Promise<unknown>;

/**
 * The cache key of a call: a statement per kind, ticker and period (so a failure of one is never stored as another's
 * result), anything else per ticker. The key is never logged (#223).
 */
export function cacheKeyOf(model: Model, args: readonly unknown[]): string {
	return model === 'statement' ? `${String(args[0])}:${String(args[1])}:${String(args[3])}` : String(args[0]);
}

/** A result in the model's shape passes through; anything else is a `SourceError` that carries no upstream text. */
export function shapeChecked<F extends AnyFetcher>(source: Source, model: Model, fn: F): F {
	const run = async (...args: Parameters<F>): Promise<unknown> => {
		const value = await fn(...args);
		if (!MODEL_CHECKS[model](value)) {
			throw new SourceError(
				'unavailable',
				`${sourceLabel(source)} sent data in an unexpected shape.`,
				`shape ${OPERATION[model]}`
			);
		}
		return value;
	};
	return run as F;
}

/** One provider's fetchers, each shape-checked, cached and logged. */
function register<S extends Source>(
	source: S,
	fetchers: { readonly [K in ModelsOf<S>]: ModelFetchers[K] }
): { readonly [K in ModelsOf<S>]: ModelFetchers[K] } {
	const entries = (Object.entries(fetchers) as [Model, AnyFetcher][]).map(([model, fn]) => [
		model,
		sourceCall(
			source,
			OPERATION[model],
			MODEL_TTL_MS[model],
			(...args: unknown[]) => cacheKeyOf(model, args),
			shapeChecked(source, model, fn) as (...args: unknown[]) => Promise<unknown>
		)
	]);
	return Object.fromEntries(entries) as { readonly [K in ModelsOf<S>]: ModelFetchers[K] };
}

/** Every provider's fetchers, ready for the views. */
export const registry = {
	fmp: register('fmp', fmpProvider.fetchers),
	yahoo: register('yahoo', yahooProvider.fetchers),
	eulerpool: register('eulerpool', eulerpoolProvider.fetchers)
} as const satisfies { readonly [S in Source]: { readonly [K in ModelsOf<S>]: ModelFetchers[K] } };

/** The bindings, unwrapped: what each provider implements, for the registration test. */
export const BINDINGS = { fmp: fmpProvider, yahoo: yahooProvider, eulerpool: eulerpoolProvider } as const;
