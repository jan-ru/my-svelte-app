// src/lib/probe/result.ts
// One probe run's result, kept as the artifact probe-<run id>-<attempt> (probe-result.json) and summed at each release. Pure.
import { runOutcome, type PageOutcome, type PageResult, type RunOutcome, type Status } from './check.ts';

/** probe-result.json, schema 1. */
export interface ProbeResult {
	readonly schema: 1;
	readonly started_at: string;
	readonly outcome: RunOutcome;
	readonly pages: readonly PageResult[];
}

export function probeResult(startedAt: Date, pages: readonly PageResult[]): ProbeResult {
	return { schema: 1, started_at: startedAt.toISOString(), outcome: runOutcome(pages), pages };
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

const isPageOutcome = (value: unknown): value is PageOutcome => value === 'up' || value === 'slow' || value === 'down';

const isRunOutcome = (value: unknown): value is RunOutcome => value === 'ok' || value === 'incident';

const isStatus = (value: unknown): value is Status =>
	value === 'timeout' ||
	value === 'network' ||
	(typeof value === 'number' && Number.isInteger(value) && value >= 100 && value <= 599);

function parsePage(value: unknown): PageResult | undefined {
	if (!isRecord(value)) return undefined;
	const { path, outcome, status, ms, checks } = value;
	if (typeof path !== 'string' || !isPageOutcome(outcome) || !isStatus(status)) return undefined;
	if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return undefined;
	if (typeof checks !== 'number' || !Number.isInteger(checks) || checks < 1) return undefined;
	return { path, outcome, status, ms, checks };
}

/** A probe-result.json, or undefined when it is not one this code wrote, so a summary never miscounts it. */
export function parseProbeResult(value: unknown): ProbeResult | undefined {
	if (!isRecord(value) || value.schema !== 1) return undefined;
	const { started_at: startedAt, outcome, pages } = value;
	if (typeof startedAt !== 'string' || Number.isNaN(Date.parse(startedAt)) || !isRunOutcome(outcome)) return undefined;
	if (!Array.isArray(pages) || pages.length === 0) return undefined;
	const parsed = (pages as readonly unknown[]).map(parsePage);
	const valid = parsed.filter((page): page is PageResult => page !== undefined);
	return valid.length === parsed.length ? { schema: 1, started_at: startedAt, outcome, pages: valid } : undefined;
}

/** The run as Markdown, for the workflow's job summary. */
export function resultMarkdown(result: ProbeResult): string {
	const rows = result.pages.map(
		(page) =>
			`| \`${page.path}\` | ${page.outcome} | ${String(page.status)} | ${String(page.ms)} | ${String(page.checks)} |`
	);
	return [
		`Probe at ${result.started_at}: ${result.outcome}`,
		'',
		'| Page | Outcome | Status | ms | Checks |',
		'|---|---|---|---|---|',
		...rows,
		''
	].join('\n');
}
