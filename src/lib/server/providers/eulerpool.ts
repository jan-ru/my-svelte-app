// src/lib/server/providers/eulerpool.ts
// Eulerpool as a provider (#230): a fetcher for each model Eulerpool declares in `PROVIDERS`, including its fair
// value and quality score (shown beside the valuation, never part of it). Statements are annual only, so the period
// is ignored. Uncached; the registry adds the cache, the events and the shape check.
import type { ModelsOf } from '../../source';
import {
	fetchEulerpoolFairValue,
	fetchEulerpoolPrices,
	fetchEulerpoolProfile,
	fetchEulerpoolQuality,
	fetchEulerpoolStatement,
	fetchEulerpoolSupplyChain
} from '../eulerpool';
import type { ProviderBinding } from './models';

export const eulerpoolProvider: ProviderBinding<'eulerpool', ModelsOf<'eulerpool'>> = {
	source: 'eulerpool',
	fetchers: {
		statement: (kind, symbol, apiKey) => fetchEulerpoolStatement(kind, symbol, apiKey),
		profile: (symbol, apiKey) => fetchEulerpoolProfile(symbol, apiKey),
		prices: (symbol, apiKey) => fetchEulerpoolPrices(symbol, apiKey),
		supplyChain: (symbol, apiKey) => fetchEulerpoolSupplyChain(symbol, apiKey),
		fairValue: (symbol, apiKey) => fetchEulerpoolFairValue(symbol, apiKey),
		quality: (symbol, apiKey) => fetchEulerpoolQuality(symbol, apiKey)
	}
};
