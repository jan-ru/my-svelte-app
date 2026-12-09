// src/lib/probe/check.ts
// What one check of a production page means, and the retries that make an alert mean lasting trouble
// (docs/observability.md). Pure: the fetcher and the wait are passed in, so tests need no network or clock.
import type { ProbeConfig } from './config.ts';

/** An HTTP status, or why there was none. */
export type Status = number | 'timeout' | 'network';
export type PageOutcome = 'up' | 'slow' | 'down';
export type RunOutcome = 'ok' | 'incident';

/** One request: its status and how long the whole response took, in milliseconds. */
export interface Check {
	readonly status: Status;
	readonly ms: number;
}

/** A page's outcome after its retries: the last check's class, status and time, and how many checks it took. */
export interface PageResult {
	readonly path: string;
	readonly outcome: PageOutcome;
	readonly status: Status;
	readonly ms: number;
	readonly checks: number;
}

export type RetryConfig = Pick<ProbeConfig, 'slow_ms' | 'attempts' | 'retry_delay_s'>;
export type FetchPage = (path: string) => Promise<Check>;
export type Wait = (ms: number) => Promise<void>;

/** Down: no answer, or anything but 200. Slow: a 200 slower than slowMs. Up otherwise. */
export function classify(check: Check, slowMs: number): PageOutcome {
	if (check.status !== 200) return 'down';
	return check.ms > slowMs ? 'slow' : 'up';
}

/** Checks a page, and again while it is down or slow, up to config.attempts checks retry_delay_s apart. */
export async function probePage(
	path: string,
	config: RetryConfig,
	fetchPage: FetchPage,
	wait: Wait
): Promise<PageResult> {
	const attempt = async (n: number): Promise<PageResult> => {
		const check = await fetchPage(path);
		const outcome = classify(check, config.slow_ms);
		if (outcome === 'up' || n >= config.attempts) {
			return { path, outcome, status: check.status, ms: check.ms, checks: n };
		}
		await wait(config.retry_delay_s * 1000);
		return attempt(n + 1);
	};
	return attempt(1);
}

/** An incident when any page ended down or slow. */
export function runOutcome(pages: readonly PageResult[]): RunOutcome {
	return pages.some((page) => page.outcome !== 'up') ? 'incident' : 'ok';
}
