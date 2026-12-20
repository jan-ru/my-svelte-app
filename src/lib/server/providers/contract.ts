// src/lib/server/providers/contract.ts
// The contract check of the scheduled run (#221): what one live call to a provider's model came to. Pure: the call is
// passed in, so the sorting is tested without the network, and an outcome names the kind only, never upstream text.
import type { Model } from '../../source';
import { SourceError } from '../source-error';
import { MODEL_CHECKS } from './models';

/**
 * - `ok`: the data has the model's shape and, for a model that must carry rows, at least one.
 * - `drift`: the provider answered, but not as the parser expects. A breaking change: fails the run.
 * - `credentials`: the provider rejected the key. Needs the owner: fails the run.
 * - `unavailable`: a rate limit, a plan without the model, a timeout or a 5xx. Expected now and then: reported, not failed.
 */
export type Outcome = 'ok' | 'drift' | 'credentials' | 'unavailable';

/** The models whose data is rows, so that an empty answer for a well-known company means the response changed. */
const NEEDS_ROWS: Readonly<Partial<Record<Model, (value: unknown) => number>>> = {
	statement: (v) => rowsOf(v, 'years'),
	ratios: (v) => rowsOf(v, 'years'),
	estimates: (v) => rowsOf(v, 'years'),
	earnings: (v) => rowsOf(v, 'years'),
	prices: (v) => (Array.isArray(v) ? v.length : 0)
};

const rowsOf = (value: unknown, key: string): number => {
	const rows = (value as Readonly<Record<string, unknown>> | null)?.[key];
	return Array.isArray(rows) ? rows.length : 0;
};

/** The sort of a `SourceError`: the parsers' own "Unexpected response" is a change, everything else `unavailable` is not. */
export function outcomeOfError(error: unknown): Outcome {
	if (!(error instanceof SourceError)) return 'drift';
	if (error.kind === 'config') return 'credentials';
	if (error.kind === 'unavailable' && error.message.startsWith('Unexpected response')) return 'drift';
	return 'unavailable';
}

/** The sort of a value a fetcher returned. */
export function outcomeOfValue(model: Model, value: unknown): Outcome {
	if (!MODEL_CHECKS[model](value)) return 'drift';
	const rows = NEEDS_ROWS[model];
	return rows !== undefined && rows(value) === 0 ? 'drift' : 'ok';
}

/** Runs one call and sorts what it came to. Never throws. */
export async function checkModel(model: Model, call: () => Promise<unknown>): Promise<Outcome> {
	try {
		return outcomeOfValue(model, await call());
	} catch (error) {
		return outcomeOfError(error);
	}
}
