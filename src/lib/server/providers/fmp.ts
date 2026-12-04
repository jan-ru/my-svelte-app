// src/lib/server/providers/fmp.ts
// Financial Modeling Prep as a provider (#230): a fetcher for each model FMP declares in `PROVIDERS`. The type makes
// the two lists match: a model declared but not bound, or bound but not declared, does not compile. Uncached; the
// registry adds the cache, the events and the shape check.
import { oneYearWindow } from '../../prices';
import type { ModelsOf } from '../../source';
import { fetchEarnings, fetchEstimates, fetchRatios, fetchStatement } from '../fmp';
import { fetchNews, fetchPeers, fetchPriceTarget, fetchPrices, fetchProfile } from '../fmp-info';
import type { ProviderBinding } from './models';

export const fmpProvider: ProviderBinding<'fmp', ModelsOf<'fmp'>> = {
	source: 'fmp',
	fetchers: {
		statement: (kind, symbol, apiKey, period) => fetchStatement(kind, symbol, apiKey, period),
		profile: (symbol, apiKey) => fetchProfile(symbol, apiKey),
		news: (symbol, apiKey) => fetchNews(symbol, apiKey),
		prices: (symbol, apiKey) => {
			const { from, to } = oneYearWindow(new Date());
			return fetchPrices(symbol, apiKey, from, to);
		},
		ratios: (symbol, apiKey) => fetchRatios(symbol, apiKey),
		estimates: (symbol, apiKey) => fetchEstimates(symbol, apiKey),
		priceTarget: (symbol, apiKey) => fetchPriceTarget(symbol, apiKey),
		earnings: (symbol, apiKey) => fetchEarnings(symbol, apiKey),
		peers: (symbol, apiKey) => fetchPeers(symbol, apiKey)
	}
};
