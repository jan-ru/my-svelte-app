// src/lib/probe/config.ts
// The settings of the production probe, probe.config.json at the repository root (docs/observability.md). Pure: the
// scripts read the file and pass its parsed JSON here. Imported relatively with .ts, as Node runs the scripts directly.

/** The settings, as probe.config.json holds them. */
export interface ProbeConfig {
	/** false turns the probe off: the scheduled run stops with success. */
	readonly enabled: boolean;
	/** Production's address, https:, without a trailing slash. */
	readonly base_url: string;
	/** The paths checked, each starting with / and without a query. */
	readonly pages: readonly string[];
	readonly timeout_ms: number;
	/** A 200 slower than this is slow. Below timeout_ms. */
	readonly slow_ms: number;
	/** Checks of a page in trouble, the first included: 1 to MAX_ATTEMPTS. */
	readonly attempts: number;
	readonly retry_delay_s: number;
	/** true: an incident fails the run, so GitHub emails the owner. */
	readonly alert: boolean;
	/** true: each run's result is kept as an artifact. */
	readonly keep_results: boolean;
	/** true: a release sums the kept results into metrics.json. */
	readonly release_summary: boolean;
}

export type ParsedConfig =
	{ readonly ok: true; readonly config: ProbeConfig } | { readonly ok: false; readonly errors: readonly string[] };

export const MAX_ATTEMPTS = 5;

const BOOLEANS = ['enabled', 'alert', 'keep_results', 'release_summary'] as const;
const NUMBERS = ['timeout_ms', 'slow_ms', 'attempts', 'retry_delay_s'] as const;
const KEYS: readonly string[] = ['base_url', 'pages', ...BOOLEANS, ...NUMBERS];

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

const isPositiveInt = (value: unknown): value is number =>
	typeof value === 'number' && Number.isInteger(value) && value > 0;

/** A path on the same host: starts with one /, and has no query, fragment or space. */
export const isPagePath = (value: unknown): value is string =>
	typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') && !/[?#\s]/.test(value);

function baseUrlErrors(value: unknown): readonly string[] {
	if (typeof value !== 'string' || !URL.canParse(value)) return ['base_url must be a URL'];
	const url = new URL(value);
	if (url.protocol !== 'https:') return ['base_url must use https:'];
	if (value.endsWith('/') || url.search !== '' || url.hash !== '') {
		return ['base_url must have no trailing slash, query or fragment'];
	}
	return [];
}

function pageErrors(value: unknown): readonly string[] {
	if (!Array.isArray(value) || value.length === 0) return ['pages must be a non-empty list'];
	const pages: readonly unknown[] = value;
	return pages
		.filter((page) => !isPagePath(page))
		.map((page) => `page ${JSON.stringify(page)} must be a path starting with / without a query`);
}

function rangeErrors(value: Readonly<Record<string, unknown>>): readonly string[] {
	const { attempts, slow_ms: slow, timeout_ms: timeout } = value;
	return [
		...(isPositiveInt(attempts) && attempts > MAX_ATTEMPTS ? [`attempts must be at most ${String(MAX_ATTEMPTS)}`] : []),
		...(isPositiveInt(slow) && isPositiveInt(timeout) && slow >= timeout ? ['slow_ms must be below timeout_ms'] : [])
	];
}

/** Every problem with the settings, in a fixed order; empty when they are valid. */
export function configErrors(value: unknown): readonly string[] {
	if (!isRecord(value)) return ['the settings must be a JSON object'];
	return [
		...Object.keys(value)
			.filter((key) => !KEYS.includes(key))
			.map((key) => `unknown setting ${key}`),
		...baseUrlErrors(value.base_url),
		...pageErrors(value.pages),
		...BOOLEANS.filter((key) => typeof value[key] !== 'boolean').map((key) => `${key} must be true or false`),
		...NUMBERS.filter((key) => !isPositiveInt(value[key])).map((key) => `${key} must be a positive whole number`),
		...rangeErrors(value)
	];
}

/** The settings, or every problem with them. */
export function parseProbeConfig(value: unknown): ParsedConfig {
	const errors = configErrors(value);
	return errors.length === 0 ? { ok: true, config: value as ProbeConfig } : { ok: false, errors };
}
