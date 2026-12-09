// src/lib/probe/summary.ts
// The production probe since the previous release, summed for metrics.json `extra` (control-tower shows those as
// repository-specific numbers) and the overview PDF's quality page. Pure. A field left out was not measured.
import { parseProbeResult, type ProbeResult } from './result.ts';

/** The runs summed: started at or after since, before until. */
export interface ProbeWindow {
	readonly since: Date;
	readonly until: Date;
}

export interface ProbeSummary {
	readonly runs: number;
	/** The share of page outcomes that were not down, in percent, to one decimal. */
	readonly uptimePct: number;
	/** Over page results with status 200, nearest rank, whole milliseconds; left out when there were none. */
	readonly p50Ms?: number;
	readonly p95Ms?: number;
	/** Runs whose outcome was incident. */
	readonly incidents: number;
}

const round1 = (x: number): number => Math.round(x * 10) / 10;

/** The nearest-rank percentile; undefined for no values. */
export function percentile(values: readonly number[], p: number): number | undefined {
	const sorted = [...values].sort((a, b) => a - b);
	return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)];
}

const inWindow = (result: ProbeResult, window: ProbeWindow): boolean => {
	const time = Date.parse(result.started_at);
	return time >= window.since.getTime() && time < window.until.getTime();
};

/** The summary of the readable results in the window (undefined when there are none), and how many were unreadable. */
export function summarize(
	values: readonly unknown[],
	window: ProbeWindow
): { readonly summary: ProbeSummary | undefined; readonly unreadable: number } {
	const parsed = values.map((value) => parseProbeResult(value));
	const readable = parsed.filter((result): result is ProbeResult => result !== undefined);
	const unreadable = parsed.length - readable.length;
	const runs = readable.filter((result) => inWindow(result, window));
	const pages = runs.flatMap((result) => result.pages);
	if (pages.length === 0) return { summary: undefined, unreadable };
	const times = pages.filter((page) => page.status === 200).map((page) => page.ms);
	const p50 = percentile(times, 50);
	const p95 = percentile(times, 95);
	return {
		unreadable,
		summary: {
			runs: runs.length,
			uptimePct: round1((pages.filter((page) => page.outcome !== 'down').length / pages.length) * 100),
			...(p50 === undefined ? {} : { p50Ms: Math.round(p50) }),
			...(p95 === undefined ? {} : { p95Ms: Math.round(p95) }),
			incidents: runs.filter((result) => result.outcome === 'incident').length
		}
	};
}

/** The metrics.json `extra` fields. */
export function toExtra(summary: ProbeSummary): Readonly<Record<string, number>> {
	return {
		production_probe_runs: summary.runs,
		production_uptime_pct: summary.uptimePct,
		...(summary.p50Ms === undefined ? {} : { production_response_p50_ms: summary.p50Ms }),
		...(summary.p95Ms === undefined ? {} : { production_response_p95_ms: summary.p95Ms }),
		production_incidents: summary.incidents
	};
}

const count = (value: unknown): number | undefined =>
	typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : undefined;

const isPct = (value: unknown): value is number => typeof value === 'number' && value >= 0 && value <= 100;

/** The summary in a metrics.json `extra`; undefined when the probe was not measured there. */
export function fromExtra(extra: unknown): ProbeSummary | undefined {
	if (typeof extra !== 'object' || extra === null) return undefined;
	const e = extra as Readonly<Record<string, unknown>>;
	const runs = count(e.production_probe_runs);
	const incidents = count(e.production_incidents);
	const uptimePct = e.production_uptime_pct;
	if (runs === undefined || incidents === undefined || !isPct(uptimePct)) return undefined;
	const p50Ms = count(e.production_response_p50_ms);
	const p95Ms = count(e.production_response_p95_ms);
	return {
		runs,
		uptimePct,
		...(p50Ms === undefined ? {} : { p50Ms }),
		...(p95Ms === undefined ? {} : { p95Ms }),
		incidents
	};
}

const plural = (n: number, word: string): string => `${String(n)} ${word}${n === 1 ? '' : 's'}`;

/** One line: "99.8% up over 336 runs, median 190 ms, p95 640 ms, 1 incident". */
export function probeText(summary: ProbeSummary): string {
	return [
		`${summary.uptimePct.toFixed(1)}% up over ${plural(summary.runs, 'run')}`,
		...(summary.p50Ms === undefined ? [] : [`median ${String(summary.p50Ms)} ms`]),
		...(summary.p95Ms === undefined ? [] : [`p95 ${String(summary.p95Ms)} ms`]),
		plural(summary.incidents, 'incident')
	].join(', ');
}
