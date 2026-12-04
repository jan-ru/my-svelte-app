// src/lib/server/source-call.ts
// A data-source fetcher with its cache and its events (#223): every lookup logs `cache_lookup`, every call that
// reaches the source logs `source_call` with its outcome and duration. Neither carries the ticker or the key. The NYU
// workbooks (compare.ts) are observed the same way.
import type { Source } from '../source';
import { cached } from './cache';
import { errorType, logEvent } from './events';
import { SourceError, failureKind } from './source-error';

/** Where a call goes: one of the company-data sources, or NYU Stern's Damodaran workbooks. */
export type CallSource = Source | 'nyu';

/** What a source call fetches, in snake_case: `statement`, `profile`, `price_target`, ... */
export type Operation =
	| 'statement'
	| 'profile'
	| 'news'
	| 'prices'
	| 'ratios'
	| 'estimates'
	| 'price_target'
	| 'earnings'
	| 'peers'
	| 'supply_chain'
	| 'fair_value'
	| 'quality'
	| 'workbook';

/**
 * Run one call to a source and log `source_call`: `ok` or the failure kind, and how long it took. A failure that is not a
 * `SourceError` (outcome `error`) also carries its class name. The result or error passes through.
 */
export async function observed<T>(
	source: CallSource,
	operation: Operation,
	run: () => Promise<T>,
	clock: () => number = () => performance.now()
): Promise<T> {
	const start = clock();
	const duration = () => Math.round(clock() - start);
	try {
		const value = await run();
		logEvent('info', 'source_call', { source, operation, outcome: 'ok', duration_ms: duration() });
		return value;
	} catch (error) {
		logEvent('warn', 'source_call', {
			source,
			operation,
			outcome: failureKind(error),
			error_type: error instanceof SourceError ? undefined : errorType(error),
			duration_ms: duration()
		});
		throw error;
	}
}

/** A cached source fetcher: the cache logs its lookups, and each call it makes to the source is observed. */
export function sourceCall<A extends unknown[], T>(
	source: Source,
	operation: Operation,
	ttlMs: number,
	keyOf: (...args: A) => string,
	fn: (...args: A) => Promise<T>
): (...args: A) => Promise<T> {
	return cached(ttlMs, keyOf, (...args: A) => observed(source, operation, () => fn(...args)), { source, operation });
}
