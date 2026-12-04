// src/lib/server/providers/yahoo.ts
// Yahoo Finance as a provider (#230): a fetcher for each model Yahoo declares in `PROVIDERS`. Yahoo needs no key, so
// the key argument is ignored. Uncached; the registry adds the cache, the events and the shape check.
import { oneYearWindow } from '../../prices';
import type { ModelsOf } from '../../source';
import { fetchYahooNews, fetchYahooPrices, fetchYahooProfile, fetchYahooStatement } from '../yahoo';
import type { ProviderBinding } from './models';

export const yahooProvider: ProviderBinding<'yahoo', ModelsOf<'yahoo'>> = {
	source: 'yahoo',
	fetchers: {
		statement: (kind, symbol, _apiKey, period) => fetchYahooStatement(kind, symbol, period),
		profile: (symbol) => fetchYahooProfile(symbol),
		news: (symbol) => fetchYahooNews(symbol),
		prices: (symbol) => {
			const { from, to } = oneYearWindow(new Date());
			return fetchYahooPrices(symbol, from, to);
		}
	}
};
