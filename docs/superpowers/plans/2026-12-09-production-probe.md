# Production Probe Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A scheduled GitHub Actions probe checks production pages every 30 minutes, alerts only on lasting trouble, keeps each run's result for 90 days, and sums the results since the last release into `metrics.json` `extra` and the overview PDF, each part switchable in `probe.config.json`.

**Architecture:** Pure, tested logic in `src/lib/probe/` (`config.ts`, `check.ts`, `result.ts`, `summary.ts`), imported relatively with `.ts` so two thin scripts run it with plain `node`: `scripts/probe.ts` (the scheduled run, `probe.yml`) and `scripts/probe-summary.ts` (a step of `release-assets.yml`). `build-metrics.ts` adds the summary to `metrics.json` as `extra`; the overview's quality page reads it back from there.

**Tech Stack:** TypeScript on Node 24 (type stripping), Vitest, GitHub Actions, `gh` and `jq` in workflow steps.

**Spec:** `docs/superpowers/specs/2026-12-09-production-probe-design.md`

## Global Constraints

- TypeScript only: `.ts` files; no `.js`, `.mjs`, `.cjs`. Scripts run with `node scripts/<name>.ts`.
- `src/lib/probe/*.ts` import each other and `src/lib/metrics.ts` imports them **relatively with the `.ts` extension** (as `src/lib/overview/` does), never `#lib/...`, because Node runs the scripts directly.
- Data shapes are `readonly`; build new values, never mutate. Prefer `map`/`filter`/`some`/`find`. Read guaranteed elements with `at()` or `get()` from `src/lib/at.ts`, never `!`.
- No `console.*` in `src/` (`events.test.ts`); scripts in `scripts/` may write to the console.
- `pnpm run check` and `pnpm run lint` report 0 errors; `pnpm run format:check` passes; `max-statements` is 40 per function, split rather than raise it.
- Node and pnpm: `export PATH=/opt/homebrew/opt/node@24/bin:$PATH` and run pnpm as `corepack pnpm`.
- Production address: `https://my-svelte-app-alpha.vercel.app`. Pages: `/`, `/industries`, `/financials`.
- Defaults: `timeout_ms` 10000, `slow_ms` 3000, `attempts` 3 (allowed 1 to 5), `retry_delay_s` 60; schedule `*/30 * * * *`; artifacts `probe-<run id>`, file `probe-result.json`, `retention-days: 90`.
- Classification: **down** = timeout, network failure, or any status other than 200; **slow** = 200 and `ms > slow_ms`; **up** otherwise. A run is **incident** when any page ends down or slow.
- `metrics.json` `extra` fields: `production_probe_runs`, `production_uptime_pct` (share of page outcomes not down, one decimal), `production_response_p50_ms`, `production_response_p95_ms` (nearest rank over page results with status 200, whole ms), `production_incidents`. Unmeasured means left out, never 0.
- The probe records nothing but path, status, response time and check count: no headers, no body, no secrets.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

---

### Task 1: Settings file and its parser

**Files:**
- Create: `probe.config.json`
- Create: `src/lib/probe/config.ts`
- Test: `src/lib/probe/config.test.ts`

**Interfaces:**
- Produces: `interface ProbeConfig` (fields below), `type ParsedConfig = { readonly ok: true; readonly config: ProbeConfig } | { readonly ok: false; readonly errors: readonly string[] }`, `parseProbeConfig(value: unknown): ParsedConfig`, `isPagePath(value: unknown): value is string`, `MAX_ATTEMPTS = 5`.

- [ ] **Step 1: Write `probe.config.json`**

```json
{
  "enabled": true,
  "base_url": "https://my-svelte-app-alpha.vercel.app",
  "pages": ["/", "/industries", "/financials"],
  "timeout_ms": 10000,
  "slow_ms": 3000,
  "attempts": 3,
  "retry_delay_s": 60,
  "alert": true,
  "keep_results": true,
  "release_summary": true
}
```

If `.prettierignore` does not already cover root JSON and `pnpm run format:check` complains, run `corepack pnpm exec prettier --write probe.config.json` and keep Prettier's layout.

- [ ] **Step 2: Write the failing test** `src/lib/probe/config.test.ts`

```ts
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isPagePath, parseProbeConfig } from './config.ts';

const VALID = {
	enabled: true,
	base_url: 'https://example.vercel.app',
	pages: ['/', '/financials'],
	timeout_ms: 10000,
	slow_ms: 3000,
	attempts: 3,
	retry_delay_s: 60,
	alert: true,
	keep_results: true,
	release_summary: true
};

describe('parseProbeConfig', () => {
	it("accepts the repository's probe.config.json", () => {
		const parsed = parseProbeConfig(JSON.parse(readFileSync('probe.config.json', 'utf8')) as unknown);
		expect(parsed).toMatchObject({ ok: true });
	});

	it('returns valid settings unchanged', () => {
		expect(parseProbeConfig(VALID)).toEqual({ ok: true, config: VALID });
	});

	it.each([
		['not an object', [], 'the settings must be a JSON object'],
		['an unknown key', { ...VALID, extra: 1 }, 'unknown setting extra'],
		['a missing key', { ...VALID, alert: undefined }, 'alert must be true or false'],
		['not a URL', { ...VALID, base_url: 'example' }, 'base_url must be a URL'],
		['http', { ...VALID, base_url: 'http://example.com' }, 'base_url must use https:'],
		['a trailing slash', { ...VALID, base_url: 'https://example.com/' }, 'base_url must have no trailing slash, query or fragment'],
		['no pages', { ...VALID, pages: [] }, 'pages must be a non-empty list'],
		['a page with a query', { ...VALID, pages: ['/?a=1'] }, 'page "/?a=1" must be a path starting with / without a query'],
		['a boolean as text', { ...VALID, keep_results: 'yes' }, 'keep_results must be true or false'],
		['zero', { ...VALID, timeout_ms: 0 }, 'timeout_ms must be a positive whole number'],
		['a fraction', { ...VALID, attempts: 1.5 }, 'attempts must be a positive whole number'],
		['too many attempts', { ...VALID, attempts: 6 }, 'attempts must be at most 5'],
		['slow at the timeout', { ...VALID, slow_ms: 10000 }, 'slow_ms must be below timeout_ms']
	])('refuses %s', (_name, value, error) => {
		const parsed = parseProbeConfig(value);
		expect(parsed.ok).toBe(false);
		expect(parsed.ok ? [] : parsed.errors).toContain(error);
	});

	it('lists every problem at once', () => {
		const parsed = parseProbeConfig({ ...VALID, alert: 1, attempts: 0 });
		expect(parsed.ok ? [] : parsed.errors).toEqual([
			'alert must be true or false',
			'attempts must be a positive whole number'
		]);
	});
});

describe('isPagePath', () => {
	it.each([
		['/', true],
		['/financials', true],
		['financials', false],
		['//evil.example', false],
		['/a#b', false],
		['/a b', false],
		[3, false]
	])('%s is %s', (value, expected) => {
		expect(isPagePath(value)).toBe(expected);
	});
});
```

- [ ] **Step 3: Run it to see it fail**

Run: `corepack pnpm exec vitest run src/lib/probe/config.test.ts`
Expected: FAIL, cannot find `./config.ts`.

- [ ] **Step 4: Write `src/lib/probe/config.ts`**

```ts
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
	| { readonly ok: true; readonly config: ProbeConfig }
	| { readonly ok: false; readonly errors: readonly string[] };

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
```

Note: `{ ...VALID, alert: undefined }` has the key `alert` with value `undefined`, which is not a boolean, so it reports `alert must be true or false`; that is what "a missing key" tests.

- [ ] **Step 5: Run the test to see it pass**

Run: `corepack pnpm exec vitest run src/lib/probe/config.test.ts`
Expected: PASS.

- [ ] **Step 6: Check, lint, commit**

Run: `corepack pnpm run check && corepack pnpm run lint && corepack pnpm run format:check`
Expected: 0 errors. Fix any lint finding in the new files without changing behaviour.

```bash
git add probe.config.json src/lib/probe/config.ts src/lib/probe/config.test.ts
git commit -m "probe: the settings file and its parser (#223)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Checks, retries and the run's result

**Files:**
- Create: `src/lib/probe/check.ts`
- Create: `src/lib/probe/result.ts`
- Test: `src/lib/probe/check.test.ts`
- Test: `src/lib/probe/result.test.ts`

**Interfaces:**
- Consumes: `ProbeConfig` from `./config.ts`.
- Produces (`check.ts`): `type Status = number | 'timeout' | 'network'`; `type PageOutcome = 'up' | 'slow' | 'down'`; `type RunOutcome = 'ok' | 'incident'`; `interface Check { readonly status: Status; readonly ms: number }`; `interface PageResult { readonly path: string; readonly outcome: PageOutcome; readonly status: Status; readonly ms: number; readonly checks: number }`; `type RetryConfig = Pick<ProbeConfig, 'slow_ms' | 'attempts' | 'retry_delay_s'>`; `type FetchPage = (path: string) => Promise<Check>`; `type Wait = (ms: number) => Promise<void>`; `classify(check: Check, slowMs: number): PageOutcome`; `probePage(path: string, config: RetryConfig, fetchPage: FetchPage, wait: Wait): Promise<PageResult>`; `runOutcome(pages: readonly PageResult[]): RunOutcome`.
- Produces (`result.ts`): `interface ProbeResult { readonly schema: 1; readonly started_at: string; readonly outcome: RunOutcome; readonly pages: readonly PageResult[] }`; `probeResult(startedAt: Date, pages: readonly PageResult[]): ProbeResult`; `parseProbeResult(value: unknown): ProbeResult | undefined`; `resultMarkdown(result: ProbeResult): string`.

- [ ] **Step 1: Write the failing test** `src/lib/probe/check.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { at } from '../at.ts';
import { classify, probePage, runOutcome, type Check, type PageResult } from './check.ts';

const RETRY = { slow_ms: 3000, attempts: 3, retry_delay_s: 60 };

/** A fetcher that answers the given checks in turn (the last one again once they run out), and what it was asked. */
function fakeFetch(checks: readonly Check[]) {
	const paths: string[] = [];
	const fetchPage = (path: string): Promise<Check> => {
		paths.push(path);
		return Promise.resolve(at(checks, Math.min(paths.length, checks.length) - 1));
	};
	return { paths, fetchPage };
}

function fakeWait() {
	const waits: number[] = [];
	const wait = (ms: number): Promise<void> => {
		waits.push(ms);
		return Promise.resolve();
	};
	return { waits, wait };
}

describe('classify', () => {
	it.each([
		[{ status: 200, ms: 3000 }, 'up'],
		[{ status: 200, ms: 3001 }, 'slow'],
		[{ status: 200, ms: 10 }, 'up'],
		[{ status: 304, ms: 10 }, 'down'],
		[{ status: 303, ms: 10 }, 'down'],
		[{ status: 500, ms: 10 }, 'down'],
		[{ status: 'timeout', ms: 10000 }, 'down'],
		[{ status: 'network', ms: 5 }, 'down']
	] as const)('%o is %s', (check, expected) => {
		expect(classify(check, 3000)).toBe(expected);
	});
});

describe('probePage', () => {
	it('checks a page once when it is up', async () => {
		const f = fakeFetch([{ status: 200, ms: 120 }]);
		const w = fakeWait();
		expect(await probePage('/', RETRY, f.fetchPage, w.wait)).toEqual({
			path: '/',
			outcome: 'up',
			status: 200,
			ms: 120,
			checks: 1
		});
		expect(f.paths).toEqual(['/']);
		expect(w.waits).toEqual([]);
	});

	it('stops retrying once the page is back', async () => {
		const f = fakeFetch([
			{ status: 500, ms: 80 },
			{ status: 200, ms: 150 }
		]);
		const w = fakeWait();
		expect(await probePage('/industries', RETRY, f.fetchPage, w.wait)).toEqual({
			path: '/industries',
			outcome: 'up',
			status: 200,
			ms: 150,
			checks: 2
		});
		expect(w.waits).toEqual([60000]);
	});

	it('ends down after every attempt failed, with the last check', async () => {
		const f = fakeFetch([
			{ status: 'network', ms: 3 },
			{ status: 502, ms: 40 },
			{ status: 'timeout', ms: 10000 }
		]);
		const w = fakeWait();
		expect(await probePage('/financials', RETRY, f.fetchPage, w.wait)).toEqual({
			path: '/financials',
			outcome: 'down',
			status: 'timeout',
			ms: 10000,
			checks: 3
		});
		expect(f.paths).toHaveLength(3);
		expect(w.waits).toEqual([60000, 60000]);
	});

	it('ends slow when the page stays slow', async () => {
		const f = fakeFetch([{ status: 200, ms: 5000 }]);
		const w = fakeWait();
		const result = await probePage('/', RETRY, f.fetchPage, w.wait);
		expect(result).toMatchObject({ outcome: 'slow', checks: 3 });
	});

	it('checks once with attempts 1', async () => {
		const f = fakeFetch([{ status: 500, ms: 10 }]);
		const w = fakeWait();
		const result = await probePage('/', { ...RETRY, attempts: 1 }, f.fetchPage, w.wait);
		expect(result).toMatchObject({ outcome: 'down', checks: 1 });
		expect(w.waits).toEqual([]);
	});
});

describe('runOutcome', () => {
	const page = (outcome: PageResult['outcome']): PageResult => ({ path: '/', outcome, status: 200, ms: 1, checks: 1 });
	it('is ok when every page ended up', () => {
		expect(runOutcome([page('up'), page('up')])).toBe('ok');
	});
	it('is an incident when a page ended slow or down', () => {
		expect(runOutcome([page('up'), page('slow')])).toBe('incident');
		expect(runOutcome([page('down')])).toBe('incident');
	});
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `corepack pnpm exec vitest run src/lib/probe/check.test.ts`
Expected: FAIL, cannot find `./check.ts`.

- [ ] **Step 3: Write `src/lib/probe/check.ts`**

```ts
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
export async function probePage(path: string, config: RetryConfig, fetchPage: FetchPage, wait: Wait): Promise<PageResult> {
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
```

- [ ] **Step 4: Run it to see it pass**

Run: `corepack pnpm exec vitest run src/lib/probe/check.test.ts`
Expected: PASS.

- [ ] **Step 5: Write the failing test** `src/lib/probe/result.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import type { PageResult } from './check.ts';
import { parseProbeResult, probeResult, resultMarkdown } from './result.ts';

const UP: PageResult = { path: '/', outcome: 'up', status: 200, ms: 182, checks: 1 };
const SLOW: PageResult = { path: '/financials', outcome: 'slow', status: 200, ms: 4120, checks: 3 };
const STARTED = new Date('2026-12-09T10:00:00.000Z');

describe('probeResult', () => {
	it('records the run and its outcome', () => {
		expect(probeResult(STARTED, [UP, SLOW])).toEqual({
			schema: 1,
			started_at: '2026-12-09T10:00:00.000Z',
			outcome: 'incident',
			pages: [UP, SLOW]
		});
		expect(probeResult(STARTED, [UP]).outcome).toBe('ok');
	});
});

describe('parseProbeResult', () => {
	it('reads back what probeResult wrote, through JSON', () => {
		const result = probeResult(STARTED, [UP, SLOW, { ...UP, path: '/industries', outcome: 'down', status: 'timeout' }]);
		expect(parseProbeResult(JSON.parse(JSON.stringify(result)) as unknown)).toEqual(result);
	});

	const valid = probeResult(STARTED, [UP]);
	it.each([
		['not an object', 'x'],
		['another schema', { ...valid, schema: 2 }],
		['a bad time', { ...valid, started_at: 'yesterday' }],
		['a bad outcome', { ...valid, outcome: 'fine' }],
		['no pages', { ...valid, pages: [] }],
		['a page without a path', { ...valid, pages: [{ ...UP, path: 3 }] }],
		['a bad page outcome', { ...valid, pages: [{ ...UP, outcome: 'meh' }] }],
		['a bad status', { ...valid, pages: [{ ...UP, status: 'lost' }] }],
		['a status out of range', { ...valid, pages: [{ ...UP, status: 99 }] }],
		['a negative time', { ...valid, pages: [{ ...UP, ms: -1 }] }],
		['zero checks', { ...valid, pages: [{ ...UP, checks: 0 }] }]
	])('refuses %s', (_name, value) => {
		expect(parseProbeResult(value)).toBeUndefined();
	});
});

describe('resultMarkdown', () => {
	it('is a heading line and a table of the pages', () => {
		expect(resultMarkdown(probeResult(STARTED, [UP, SLOW]))).toBe(
			[
				'Probe at 2026-12-09T10:00:00.000Z: incident',
				'',
				'| Page | Outcome | Status | ms | Checks |',
				'|---|---|---|---|---|',
				'| `/` | up | 200 | 182 | 1 |',
				'| `/financials` | slow | 200 | 4120 | 3 |',
				''
			].join('\n')
		);
	});
});
```

- [ ] **Step 6: Run it to see it fail**

Run: `corepack pnpm exec vitest run src/lib/probe/result.test.ts`
Expected: FAIL, cannot find `./result.ts`.

- [ ] **Step 7: Write `src/lib/probe/result.ts`**

```ts
// src/lib/probe/result.ts
// One probe run's result, kept as the artifact probe-<run id> (probe-result.json) and summed at each release. Pure.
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
		(page) => `| \`${page.path}\` | ${page.outcome} | ${String(page.status)} | ${String(page.ms)} | ${String(page.checks)} |`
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
```

- [ ] **Step 8: Run the tests to see them pass**

Run: `corepack pnpm exec vitest run src/lib/probe/`
Expected: PASS.

- [ ] **Step 9: Check, lint, commit**

Run: `corepack pnpm run check && corepack pnpm run lint && corepack pnpm run format:check`
Expected: 0 errors.

```bash
git add src/lib/probe/check.ts src/lib/probe/check.test.ts src/lib/probe/result.ts src/lib/probe/result.test.ts
git commit -m "probe: checks, retries and the run's result (#223)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: The probe script and its scheduled workflow

**Files:**
- Create: `scripts/probe.ts`
- Create: `.github/workflows/probe.yml`

**Interfaces:**
- Consumes: `parseProbeConfig`, `ProbeConfig` (`config.ts`); `probePage`, `Check` (`check.ts`); `probeResult`, `resultMarkdown` (`result.ts`).
- Produces: `node scripts/probe.ts [--out <file>]`. Exit 0: probe off, or no incident, or an incident with `alert: false`. Exit 1: an incident with `alert: true`. Exit 2: broken settings. Writes `<file>` only when `keep_results` is true and the probe ran. Appends `resultMarkdown` to `$GITHUB_STEP_SUMMARY` when that is set.

- [ ] **Step 1: Write `scripts/probe.ts`**

```ts
// Checks production for the scheduled probe (.github/workflows/probe.yml, docs/observability.md).
//
//   node scripts/probe.ts [--out probe-result.json]
//
// Reads probe.config.json. Requests each page anonymously, with no cookies, and records only its status, response time
// and number of checks. Exits 0 when the probe is off or nothing lasted, 1 on an incident with `alert` on, 2 when the
// settings are broken. Writes the result to --out when `keep_results` is on. The logic is src/lib/probe/ (pure).
import fs from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { probePage, type Check } from '../src/lib/probe/check.ts';
import { parseProbeConfig, type ProbeConfig } from '../src/lib/probe/config.ts';
import { probeResult, resultMarkdown } from '../src/lib/probe/result.ts';

/** One anonymous GET, timed to the end of the body. Never throws: a failure is a status of its own. */
async function fetchPage(config: ProbeConfig, path: string): Promise<Check> {
	const started = performance.now();
	const elapsed = (): number => Math.round(performance.now() - started);
	try {
		const response = await fetch(config.base_url + path, {
			redirect: 'manual',
			signal: AbortSignal.timeout(config.timeout_ms),
			headers: { 'user-agent': 'my-svelte-app-probe' }
		});
		await response.arrayBuffer();
		return { status: response.status, ms: elapsed() };
	} catch (error) {
		const timedOut = error instanceof Error && error.name === 'TimeoutError';
		return { status: timedOut ? 'timeout' : 'network', ms: elapsed() };
	}
}

function readConfig(): ProbeConfig {
	const parsed = parseProbeConfig(JSON.parse(fs.readFileSync('probe.config.json', 'utf8')) as unknown);
	if (parsed.ok) return parsed.config;
	console.error(`probe.config.json is not valid:\n- ${parsed.errors.join('\n- ')}`);
	process.exit(2);
}

const { values } = parseArgs({ options: { out: { type: 'string' } } });
const config = readConfig();
if (!config.enabled) {
	console.log('The probe is off (enabled: false in probe.config.json).');
	process.exit(0);
}

const startedAt = new Date();
const pages = await Promise.all(
	config.pages.map((path) =>
		probePage(
			path,
			config,
			(p) => fetchPage(config, p),
			(ms) => sleep(ms)
		)
	)
);
const result = probeResult(startedAt, pages);
const markdown = resultMarkdown(result);
console.log(markdown);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown);
if (config.keep_results && values.out) fs.writeFileSync(values.out, `${JSON.stringify(result, null, 2)}\n`);

if (result.outcome === 'incident') {
	console.error(
		config.alert
			? '::error::Production stayed down or slow through every retry: see the table above.'
			: '::warning::Production stayed down or slow, but alert is off in probe.config.json.'
	);
	if (config.alert) process.exit(1);
}
```

If ESLint covers `scripts/` and flags `process.exit` inside `readConfig` as making its return type wrong, keep the shape (`process.exit` returns `never`) and only adjust what the linter names.

- [ ] **Step 2: Run it against production once, by hand**

Run: `node scripts/probe.ts --out "$TMPDIR/probe-result.json" && cat "$TMPDIR/probe-result.json"`
Expected: a table with the three pages `up` (or `slow`), exit 0, and a JSON file with `"schema": 1`. A real outage makes this fail; then rerun later rather than changing code.

- [ ] **Step 3: Check the off switch**

Run: `cp probe.config.json "$TMPDIR/probe.bak" && sed -i '' 's/"enabled": true/"enabled": false/' probe.config.json && node scripts/probe.ts; echo "exit $?"; cp "$TMPDIR/probe.bak" probe.config.json && git diff --exit-code probe.config.json`
Expected: `The probe is off ...`, `exit 0`, and no diff left.

- [ ] **Step 4: Write `.github/workflows/probe.yml`**

```yaml
name: Production probe (scheduled)

# Stage: scheduled, not tied to a change. See docs/observability.md and docs/workflows.md.
# Requests the pages in probe.config.json on production, anonymously, and records each one's status and response time.
# A page that stays down or slow through every retry fails the run, which emails the repo owner (when `alert` is on).
# Each run's result is kept as the artifact probe-<run id> for 90 days (when `keep_results` is on); a release sums them
# into metrics.json (release-assets.yml). GitHub may start a scheduled run late or drop it, and disables the schedule
# after 60 days without activity in the repository.
on:
  schedule:
    - cron: "*/30 * * * *"
  workflow_dispatch:

permissions:
  contents: read

concurrency:
  group: probe
  cancel-in-progress: false

jobs:
  probe:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    permissions:
      contents: read
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      # the script imports only node built-ins and src/lib/probe/, so nothing is installed
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version: 24
      - run: node scripts/probe.ts --out probe-result.json
      # kept even when the run failed: an incident is what the summary needs most
      - uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2
        if: always() && hashFiles('probe-result.json') != ''
        with:
          name: probe-${{ github.run_id }}
          path: probe-result.json
          retention-days: 90
          if-no-files-found: ignore
```

- [ ] **Step 5: Lint the workflow**

Run: `command -v actionlint >/dev/null && actionlint .github/workflows/probe.yml || echo "actionlint not installed; checked by eye"`
Expected: no findings (or the fallback message).

- [ ] **Step 6: Check, lint, commit**

Run: `corepack pnpm run check && corepack pnpm run lint && corepack pnpm run format:check && corepack pnpm run check:ts-only`
Expected: 0 errors.

```bash
git add scripts/probe.ts .github/workflows/probe.yml
git commit -m "probe: the probe script and its scheduled workflow (#223)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: The summary since the last release

**Files:**
- Create: `src/lib/probe/summary.ts`
- Create: `scripts/probe-summary.ts`
- Test: `src/lib/probe/summary.test.ts`

**Interfaces:**
- Consumes: `parseProbeResult`, `ProbeResult` (`result.ts`); `probeResult` and `PageResult` in tests.
- Produces: `interface ProbeWindow { readonly since: Date; readonly until: Date }`; `interface ProbeSummary { readonly runs: number; readonly uptimePct: number; readonly p50Ms?: number; readonly p95Ms?: number; readonly incidents: number }`; `percentile(values: readonly number[], p: number): number | undefined`; `summarize(values: readonly unknown[], window: ProbeWindow): { readonly summary: ProbeSummary | undefined; readonly unreadable: number }`; `toExtra(summary: ProbeSummary): Readonly<Record<string, number>>`; `fromExtra(extra: unknown): ProbeSummary | undefined`; `probeText(summary: ProbeSummary): string`. Script: `node scripts/probe-summary.ts <dir> --since <iso> --until <iso>` prints `toExtra(...)` JSON, or `{}`.

- [ ] **Step 1: Write the failing test** `src/lib/probe/summary.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import type { PageResult } from './check.ts';
import { probeResult } from './result.ts';
import { fromExtra, percentile, probeText, summarize, toExtra, type ProbeSummary } from './summary.ts';

const page = (path: string, outcome: PageResult['outcome'], status: PageResult['status'], ms: number): PageResult => ({
	path,
	outcome,
	status,
	ms,
	checks: outcome === 'up' ? 1 : 3
});
const run = (time: string, pages: readonly PageResult[]) => probeResult(new Date(time), pages);
const WINDOW = { since: new Date('2026-12-01T00:00:00Z'), until: new Date('2026-12-08T00:00:00Z') };

describe('percentile', () => {
	it('is the nearest rank', () => {
		expect(percentile([], 50)).toBeUndefined();
		expect(percentile([7], 95)).toBe(7);
		expect(percentile([4, 1, 3, 2], 50)).toBe(2);
		expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20], 95)).toBe(19);
	});
});

describe('summarize', () => {
	it('measures nothing without runs in the window', () => {
		expect(summarize([], WINDOW)).toEqual({ summary: undefined, unreadable: 0 });
		const outside = [run('2026-11-30T23:59:59Z', [page('/', 'up', 200, 100)]), run('2026-12-08T00:00:00Z', [page('/', 'up', 200, 100)])];
		expect(summarize(outside, WINDOW).summary).toBeUndefined();
	});

	it('sums runs that were all up', () => {
		const runs = [
			run('2026-12-01T00:00:00Z', [page('/', 'up', 200, 100), page('/financials', 'up', 200, 300)]),
			run('2026-12-02T00:00:00Z', [page('/', 'up', 200, 200), page('/financials', 'up', 200, 400)])
		];
		expect(summarize(runs, WINDOW)).toEqual({
			summary: { runs: 2, uptimePct: 100, p50Ms: 200, p95Ms: 400, incidents: 0 },
			unreadable: 0
		});
	});

	it('counts slow as up and down as not, and an incident per run', () => {
		const runs = [
			run('2026-12-03T00:00:00Z', [page('/', 'up', 200, 100), page('/financials', 'slow', 200, 5000)]),
			run('2026-12-04T00:00:00Z', [page('/', 'down', 'timeout', 10000), page('/financials', 'up', 200, 300)]),
			run('2026-12-05T00:00:00Z', [page('/', 'up', 200, 150), page('/financials', 'up', 200, 250)])
		];
		expect(summarize(runs, WINDOW).summary).toEqual({ runs: 3, uptimePct: 83.3, p50Ms: 250, p95Ms: 5000, incidents: 2 });
	});

	it('leaves the response times out when no page answered 200', () => {
		const runs = [run('2026-12-03T00:00:00Z', [page('/', 'down', 500, 40)])];
		expect(summarize(runs, WINDOW).summary).toEqual({ runs: 1, uptimePct: 0, incidents: 1 });
	});

	it('skips and counts what it cannot read', () => {
		const runs = [run('2026-12-03T00:00:00Z', [page('/', 'up', 200, 100)]), { schema: 9 }, 'garbage', undefined];
		expect(summarize(runs, WINDOW)).toEqual({
			summary: { runs: 1, uptimePct: 100, p50Ms: 100, p95Ms: 100, incidents: 0 },
			unreadable: 3
		});
	});
});

const FULL: ProbeSummary = { runs: 336, uptimePct: 99.8, p50Ms: 190, p95Ms: 640, incidents: 1 };

describe('toExtra and fromExtra', () => {
	it('names the metrics.json extra fields', () => {
		expect(toExtra(FULL)).toEqual({
			production_probe_runs: 336,
			production_uptime_pct: 99.8,
			production_response_p50_ms: 190,
			production_response_p95_ms: 640,
			production_incidents: 1
		});
		expect(toExtra({ runs: 1, uptimePct: 0, incidents: 1 })).toEqual({
			production_probe_runs: 1,
			production_uptime_pct: 0,
			production_incidents: 1
		});
	});

	it('reads back what toExtra wrote, and nothing else', () => {
		expect(fromExtra(toExtra(FULL))).toEqual(FULL);
		expect(fromExtra(toExtra({ runs: 1, uptimePct: 0, incidents: 1 }))).toEqual({ runs: 1, uptimePct: 0, incidents: 1 });
		expect(fromExtra(undefined)).toBeUndefined();
		expect(fromExtra({})).toBeUndefined();
		expect(fromExtra({ ...toExtra(FULL), production_probe_runs: 'many' })).toBeUndefined();
		expect(fromExtra({ ...toExtra(FULL), production_uptime_pct: 101 })).toBeUndefined();
	});
});

describe('probeText', () => {
	it('is one line for the quality page', () => {
		expect(probeText(FULL)).toBe('99.8% up over 336 runs, median 190 ms, p95 640 ms, 1 incident');
		expect(probeText({ runs: 1, uptimePct: 0, incidents: 2 })).toBe('0.0% up over 1 run, 2 incidents');
	});
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `corepack pnpm exec vitest run src/lib/probe/summary.test.ts`
Expected: FAIL, cannot find `./summary.ts`.

- [ ] **Step 3: Write `src/lib/probe/summary.ts`**

```ts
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
```

- [ ] **Step 4: Run it to see it pass**

Run: `corepack pnpm exec vitest run src/lib/probe/summary.test.ts`
Expected: PASS.

- [ ] **Step 5: Write `scripts/probe-summary.ts`**

```ts
// Sums the production probe's kept results for a release (release-assets.yml, docs/observability.md).
//
//   node scripts/probe-summary.ts <dir> --since <iso time> --until <iso time> > probe-extra.json
//
// <dir> holds the probe-result.json of each run, under any name ending in .json. Prints the metrics.json `extra`
// fields, or {} when no run falls in the window. A file it cannot read is skipped and counted in a warning.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { summarize, toExtra } from '../src/lib/probe/summary.ts';

const USAGE = 'usage: node scripts/probe-summary.ts <dir> --since <iso time> --until <iso time>';

function readJson(file: string): unknown {
	try {
		return JSON.parse(fs.readFileSync(file, 'utf8')) as unknown;
	} catch {
		return undefined;
	}
}

const { values, positionals } = parseArgs({
	allowPositionals: true,
	options: { since: { type: 'string' }, until: { type: 'string' } }
});
const dir = positionals[0];
const since = new Date(values.since ?? '');
const until = new Date(values.until ?? '');
if (!dir || Number.isNaN(since.getTime()) || Number.isNaN(until.getTime())) {
	console.error(USAGE);
	process.exit(2);
}

const files = fs
	.readdirSync(dir)
	.filter((name) => name.endsWith('.json'))
	.map((name) => readJson(path.join(dir, name)));
const { summary, unreadable } = summarize(files, { since, until });
if (unreadable > 0) console.error(`::warning::${String(unreadable)} probe result(s) could not be read and were skipped`);
console.error(`probe: ${String(files.length)} result(s) read, ${summary ? String(summary.runs) : '0'} in the window`);
console.log(JSON.stringify(summary ? toExtra(summary) : {}));
```

- [ ] **Step 6: Try the script on a small directory**

```bash
d="$TMPDIR/probe-try" && rm -rf "$d" && mkdir -p "$d" && node scripts/probe.ts --out "$d/1.json" ; echo '{}' > "$d/bad.json"
node scripts/probe-summary.ts "$d" --since 2000-01-01T00:00:00Z --until 2100-01-01T00:00:00Z
node scripts/probe-summary.ts "$d" --since 2000-01-01T00:00:00Z --until 2000-01-02T00:00:00Z
```

Expected: the first prints `{"production_probe_runs":1,...}` and a warning for 1 unreadable result; the second prints `{}`.

- [ ] **Step 7: Check, lint, commit**

Run: `corepack pnpm run check && corepack pnpm run lint && corepack pnpm run format:check`
Expected: 0 errors.

```bash
git add src/lib/probe/summary.ts src/lib/probe/summary.test.ts scripts/probe-summary.ts
git commit -m "probe: the summary since the last release (#223)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: The summary in metrics.json, the overview PDF and the release workflow

**Files:**
- Modify: `src/lib/metrics.ts` (the `Metrics` and `MetricsInput` interfaces, `buildMetrics`)
- Modify: `src/lib/metrics.test.ts`
- Modify: `scripts/build-metrics.ts`
- Modify: `src/lib/overview/quality.ts` (`qualityView`)
- Modify: `src/lib/overview/quality.test.ts`
- Modify: `.github/workflows/release-assets.yml` (`pull_request.paths`, the `build` job's permissions and a new step)

**Interfaces:**
- Consumes: `fromExtra`, `toExtra`, `probeText` from `src/lib/probe/summary.ts`.
- Produces: `Metrics.extra?: Readonly<Record<string, number | string | boolean>>`; `MetricsInput.probe?: unknown` (the parsed `reports/probe-extra.json`); a quality row labelled `Production since the last release (probe)`.

- [ ] **Step 1: Write the failing tests**

In `src/lib/metrics.test.ts`, add (reuse the file's existing minimal valid input; it is the object the existing `buildMetrics` tests pass, with `env` naming `GITHUB_REPOSITORY`, `GITHUB_SHA`, `GITHUB_REF`; call it `BASE` here and use the file's own name for it):

```ts
describe('buildMetrics: the production probe', () => {
	const extra = {
		production_probe_runs: 336,
		production_uptime_pct: 99.8,
		production_response_p50_ms: 190,
		production_response_p95_ms: 640,
		production_incidents: 1
	};
	it('adds the probe summary as extra', () => {
		expect(buildMetrics({ ...BASE, probe: extra }).extra).toEqual(extra);
	});
	it('leaves extra out when the probe was not measured', () => {
		expect(buildMetrics({ ...BASE, probe: {} })).not.toHaveProperty('extra');
		expect(buildMetrics({ ...BASE, probe: undefined })).not.toHaveProperty('extra');
		expect(buildMetrics({ ...BASE, probe: { production_probe_runs: 'x' } })).not.toHaveProperty('extra');
	});
});
```

In `src/lib/overview/quality.test.ts`:
- every existing expectation of `view.rows` gains a sixth entry at the end: `['not measured', undefined]` for metrics without `extra` (and the same for `qualityView(undefined)`), in whichever form that test compares rows;
- add:

```ts
it('shows the production probe from metrics.json extra', () => {
	const view = qualityView({
		...METRICS,
		extra: {
			production_probe_runs: 336,
			production_uptime_pct: 99.8,
			production_response_p50_ms: 190,
			production_response_p95_ms: 640,
			production_incidents: 1
		}
	});
	expect(view.rows.at(-1)).toEqual({
		label: 'Production since the last release (probe)',
		value: '99.8% up over 336 runs, median 190 ms, p95 640 ms, 1 incident',
		ok: false
	});
	expect(
		qualityView({ ...METRICS, extra: { production_probe_runs: 2, production_uptime_pct: 100, production_incidents: 0 } })
			.rows.at(-1)?.ok
	).toBe(true);
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `corepack pnpm exec vitest run src/lib/metrics.test.ts src/lib/overview/quality.test.ts`
Expected: FAIL (no `probe` input, no `extra`, five rows instead of six).

- [ ] **Step 3: Change `src/lib/metrics.ts`**

Add the import after the header comment:

```ts
import { fromExtra, toExtra } from './probe/summary.ts';
```

In `interface Metrics`, after `gates`:

```ts
	/** Repository-specific numbers, shown by control-tower but never compared across repositories: the production probe. */
	readonly extra?: Readonly<Record<string, number | string | boolean>>;
```

In `interface MetricsInput`, after `testResult`:

```ts
	/** The production probe's `extra` fields (`scripts/probe-summary.ts`), or {} when nothing was measured. */
	readonly probe?: unknown;
```

In `buildMetrics`, before `return`:

```ts
	const probe = fromExtra(input.probe);
```

and as the last entry of the returned object:

```ts
		...(probe ? { extra: toExtra(probe) } : {})
```

Update the file's header comment only if it lists the measured parts.

- [ ] **Step 4: Change `scripts/build-metrics.ts`**

In the header list of `<reports-dir>`, add the line `//   probe-extra.json              the production probe since the last release (scripts/probe-summary.ts)`, and in the `buildMetrics({...})` call add:

```ts
	probe: readJson(path.join(dir, 'probe-extra.json')),
```

- [ ] **Step 5: Change `src/lib/overview/quality.ts`**

Add `import { fromExtra, probeText } from '../probe/summary.ts';` beside the existing imports. In `qualityView`, add `const probe = fromExtra(metrics?.extra);` with the other constants, and append to `rows`:

```ts
			{
				label: 'Production since the last release (probe)',
				value: probe ? probeText(probe) : NOT_MEASURED,
				ok: probe ? probe.incidents === 0 : undefined
			}
```

If `isMetrics` checks keys strictly, make sure a document with `extra` still passes it (add a case to its test if it has one).

- [ ] **Step 6: Run the tests to see them pass**

Run: `corepack pnpm exec vitest run src/lib/metrics.test.ts src/lib/overview/`
Expected: PASS. If a page-rendering test (`pages.ts`, `document.ts`) counts quality rows, update its expectation to six rows.

- [ ] **Step 7: Change `.github/workflows/release-assets.yml`**

1. Under `on.pull_request.paths`, after `- src/lib/metrics.ts`, add:

```yaml
      - src/lib/probe/**
      - scripts/probe-summary.ts
      - scripts/build-metrics.ts
```

(skip `scripts/build-metrics.ts` if it is already listed).

2. In the `build` job's `permissions`, add `actions: read` (the probe artifacts are listed and downloaded with the job's token).

3. Insert this step directly **before** the step `- name: metrics.json`:

```yaml
      # The production probe since the previous release (probe.yml, docs/observability.md): its kept results, summed by
      # scripts/probe-summary.ts into reports/probe-extra.json, which build-metrics.ts adds as metrics.json `extra` and
      # the PDF shows on its quality page. Measured, not a gate: `release_summary: false`, no previous release, no
      # runs, or a failure leaves the fields out (not measured).
      - name: Production probe since the last release
        if: env.TAG != ''
        continue-on-error: true
        env:
          GH_TOKEN: ${{ github.token }}
        run: |
          if [ "$(jq -r .release_summary probe.config.json)" != "true" ]; then echo "release_summary is off"; exit 0; fi
          prev=$(git describe --tags --abbrev=0 "$TAG^" 2>/dev/null) || { echo "no previous release"; exit 0; }
          since=$(git log -1 --format=%cI "$prev")
          since_epoch=$(git log -1 --format=%ct "$prev")
          until=$(git log -1 --format=%cI HEAD)
          dir="$RUNNER_TEMP/probe"
          mkdir -p "$dir" reports
          gh api --paginate "repos/$GITHUB_REPOSITORY/actions/artifacts?per_page=100" \
            --jq ".artifacts[] | select(.name | startswith(\"probe-\")) | select(.expired | not)
                  | select((.created_at | fromdateiso8601) >= $since_epoch) | .id" |
            while read -r id; do
              gh api "repos/$GITHUB_REPOSITORY/actions/artifacts/$id/zip" > "$dir/$id.zip" &&
                unzip -p "$dir/$id.zip" probe-result.json > "$dir/$id.json" || rm -f "$dir/$id.json"
              rm -f "$dir/$id.zip"
            done
          node scripts/probe-summary.ts "$dir" --since "$since" --until "$until" > reports/probe-extra.json
          cat reports/probe-extra.json
```

- [ ] **Step 8: Lint the workflow and run everything**

Run: `command -v actionlint >/dev/null && actionlint .github/workflows/release-assets.yml || echo "actionlint not installed"`
Run: `corepack pnpm test && corepack pnpm run check && corepack pnpm run lint && corepack pnpm run format:check`
Expected: all pass, 0 errors.

- [ ] **Step 9: Build a preview PDF and look at the quality page**

Run: `printf '%s' '{"production_probe_runs":3,"production_uptime_pct":100,"production_incidents":0}' > "$TMPDIR/probe-extra.json"` then build metrics into a temp dir with it (`mkdir -p "$TMPDIR/r" && cp "$TMPDIR/probe-extra.json" "$TMPDIR/r/" && GITHUB_REPOSITORY=jan-ru/my-svelte-app GITHUB_SHA=x GITHUB_REF=refs/tags/test node scripts/build-metrics.ts "$TMPDIR/r" > "$TMPDIR/metrics.json" && jq .extra "$TMPDIR/metrics.json"`).
Expected: the three fields under `extra`. (Building the full PDF needs network and `gh`; skip it if it fails for that reason and say so in the report.)

- [ ] **Step 10: Commit**

```bash
git add src/lib/metrics.ts src/lib/metrics.test.ts scripts/build-metrics.ts src/lib/overview/ .github/workflows/release-assets.yml
git commit -m "probe: the summary in metrics.json extra, the quality page and the release run (#223)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Docs and ADR-018

**Files:**
- Create: `docs/observability.md`
- Create: `docs/adr/0018-production-probe.md`
- Modify: `docs/adr/README.md` (index row)
- Modify: `src/lib/overview/adr.ts` (`ADR_THEMES`)
- Modify: `docs/logging.md` (*Not yet*)
- Modify: `docs/workflows.md` (stage table; metrics table)
- Modify: `docs/overview.md` (§4, one sentence)
- Modify: `AGENTS.md` (one convention line; `CLAUDE.md` is a symlink to it)

**Interfaces:**
- Consumes: everything above; names and defaults from Global Constraints.

- [ ] **Step 1: Write `docs/observability.md`**

```markdown
# Observability

What watches production, and what to do when it says something is wrong. The decision is [ADR-018](adr/0018-production-probe.md); the open question of a destination for the app's own events is #223.

## The production probe

`.github/workflows/probe.yml` runs every 30 minutes (and by hand: Actions → Production probe → Run workflow). `scripts/probe.ts` requests each page in `probe.config.json` on production, anonymously and without cookies, and records its status, its response time and how many checks it took. Nothing else: no headers, no body, no secret.

- `/` and `/industries` are usually served from Vercel's cache; `/financials` always runs the server (the locked page is rendered for every anonymous request), so a failing server function is noticed too.
- A page is **down** on a timeout, a network failure or any status but 200, and **slow** when a 200 takes longer than `slow_ms`. A page in trouble is checked again, up to `attempts` checks `retry_delay_s` apart. Only a page still down or slow at its last check makes the run an **incident**.
- The logic is pure and tested in `src/lib/probe/`; the script and the workflow only do the I/O.

### Settings: `probe.config.json`

| Setting | Default | What it does |
|---|---|---|
| `enabled` | `true` | `false` turns the probe off: the run starts and stops with success |
| `base_url` | production | `https:`, no trailing slash |
| `pages` | `/`, `/industries`, `/financials` | paths, no query |
| `timeout_ms` | 10000 | a request still running is a timeout |
| `slow_ms` | 3000 | a 200 slower than this is slow; below `timeout_ms` |
| `attempts` | 3 | checks of a page in trouble, 1 to 5 |
| `retry_delay_s` | 60 | between checks |
| `alert` | `true` | an incident fails the run, so GitHub emails the owner |
| `keep_results` | `true` | each run's result is kept as an artifact |
| `release_summary` | `true` | a release sums the kept results into `metrics.json` |

A test reads the file (`src/lib/probe/config.test.ts`), so a broken setting fails CI, not the scheduled run. The schedule itself is the cron line in `probe.yml`, which GitHub reads from there.

### Limits

- GitHub may start a scheduled run late or drop it when it is busy: this is a coarse check, not monitoring to the minute. `production_probe_runs` shows how many runs a release summed.
- GitHub disables a schedule after 60 days without activity in the repository; re-enable it under Actions.
- Pages behind the login are not probed: that would need a test account's session as a secret.

## When an alert arrives

The email says the *Production probe* run failed.

1. Open the run: its summary has a table of each page's outcome, status, time and checks.
2. Check [Vercel's status page](https://www.vercel-status.com/) and the project's runtime log in Vercel (it keeps only a short window on Hobby: look soon). The app's own events are described in [logging.md](logging.md).
3. Check what was deployed last: the latest release and its `deploy` job in `release-assets.yml`.
4. If the last release caused it, roll back as [RELEASING.md](../RELEASING.md) says (Vercel's Instant Rollback, or a manual run of `release-assets.yml` for the previous tag).
5. A single failed run that the next run does not repeat needs no action.

## What is kept, where and for how long

| What | Where | Kept |
|---|---|---|
| Each probe run's result (`probe-result.json`) | the artifact `probe-<run id>` of the run | 90 days |
| The summary per release | `metrics.json` `extra` (`production_*`) and the overview PDF's quality page | with the release |
| The app's structured events | Vercel's runtime log | a short window on Hobby |

Only people with access to the repository see the artifacts and runs. The summary is part of each release, which is public with the repository.

## The summary per release

At a release tag, the `build` job of `release-assets.yml` downloads the probe artifacts created since the previous release tag's commit, and `scripts/probe-summary.ts` sums the runs that started in that window:

| Field | Meaning |
|---|---|
| `production_probe_runs` | runs summed |
| `production_uptime_pct` | share of page outcomes that were not down, one decimal |
| `production_response_p50_ms`, `production_response_p95_ms` | nearest-rank percentiles over page results with status 200 |
| `production_incidents` | runs whose outcome was incident |

A field left out was not measured: with `release_summary: false`, no previous release, no runs in the window, or a failed download, the fields and the PDF's figures are left out, never written as 0. A failure here never stops the release.
```

- [ ] **Step 2: Write `docs/adr/0018-production-probe.md`** (same front matter and headings as `0017-client-files.md`)

```markdown
---
status: Accepted
date: 2026-12-09
decision-makers: Jan-Ru Muller (sole maintainer)
---
# ADR-018: A production probe before a log destination

- **Accepted:** 2026-12-09, with the probe (`docs/superpowers/specs/2026-12-09-production-probe-design.md`).
- **Component:** `src/lib/probe/`, `scripts/probe.ts`, `scripts/probe-summary.ts`, `.github/workflows/probe.yml`, `probe.config.json`

## Context

Nothing watched production (#223). The app writes structured events (`docs/logging.md`), but they reach only Vercel's runtime log, which keeps a short window on the Hobby plan. On Hobby, Vercel's log drains and Observability Plus need the Pro plan, so keeping the events means the app sending them to an outside service itself, with an account and one more secret. The move to Cloudflare (#175) would bring analytics with the platform.

## Decision

Watch production from outside first, with a scheduled probe in GitHub Actions: every 30 minutes it requests a few pages anonymously and records status and response time. It alerts (a failed run, which GitHub emails) only on trouble that lasts through every retry, keeps each run's result for 90 days, and each release sums the results since the previous one into `metrics.json` `extra` and the overview PDF. Every part is switched in `probe.config.json`. The app's events get no destination yet.

## Consequences

- No app change, no secret, no outside account; the probe sees nothing private.
- It sees availability and response time as a visitor does, including the server function (through the anonymous `/financials`), but not the app's inner numbers: per-source failure rates, latency and cache hits stay in Vercel's short log. #223 stays open for those.
- GitHub's scheduler is coarse: runs can be late or dropped, and the schedule stops after 60 days without repository activity.
- Each release records production's uptime, response time and incidents since the last one, which control-tower shows.
```

- [ ] **Step 3: Index the ADR and give it a theme**

In `docs/adr/README.md`, after the ADR-017 row, add:

```markdown
| ADR-018 | A production probe before a log destination | Accepted | [0018-production-probe.md](0018-production-probe.md) |
```

In `src/lib/overview/adr.ts`, add to `ADR_THEMES` after `'ADR-017': 'Valuation'`:

```ts
	'ADR-018': 'Delivery'
```

(with the comma on the line before). Run `corepack pnpm exec vitest run src/lib/overview/adr.test.ts` — expected PASS.

- [ ] **Step 4: Update `docs/logging.md`**

Replace the *Not yet* bullet that starts `- **A destination.**` with:

```markdown
- **A destination.** The lines go to the host's log (Vercel's runtime log today, a short window on Hobby). Where they are kept and summed is still #223. Meanwhile production is watched from outside by the probe ([observability.md](observability.md), ADR-018).
```

- [ ] **Step 5: Update `docs/workflows.md`**

In the stage table, after the SheetJS check row, add:

```markdown
| | Production probe: the pages in `probe.config.json`, status and response time; a lasting failure fails the run ([observability.md](observability.md)) | `probe.yml` | Every 30 minutes, or by hand | n/a |
```

In the opening paragraph's list of workflow stages, add **Production probe (scheduled)** beside **NYU data check (scheduled)**. In the "Metrics for control-tower" table, after the `gates` row, add:

```markdown
| `extra.production_*` | The production probe since the previous release: runs, uptime, p50 and p95 response time, incidents (`scripts/probe-summary.ts`, [observability.md](observability.md#the-summary-per-release)). Releases only; left out when not measured |
```

- [ ] **Step 6: Update `docs/overview.md` §4**

At the end of the §4 paragraph (after "...and what runs at each stage in [docs/workflows.md](workflows.md)."), add:

```markdown
Production is watched from outside by a scheduled probe, and each release sums its uptime and response times since the last one ([docs/observability.md](observability.md)).
```

- [ ] **Step 7: Update `AGENTS.md`**

After the **Logging** bullet, add:

```markdown
- **Production probe** (ADR-018, `docs/observability.md`): `probe.yml` checks the pages in `probe.config.json` every 30 minutes; the logic is pure in `src/lib/probe/` (imported relatively with `.ts`, as the scripts run it with plain `node`). Each part (`alert`, `keep_results`, `release_summary`, the probe itself) is switched in `probe.config.json`, which `config.test.ts` checks. It records only path, status, time and check count.
```

- [ ] **Step 8: Run everything**

Run: `corepack pnpm test && corepack pnpm run check && corepack pnpm run lint && corepack pnpm run format:check && corepack pnpm run check:ts-only`
Expected: all pass. If a links test (`src/lib/overview/links.test.ts`) checks relative links in the docs, it passes because every linked file exists.

- [ ] **Step 9: Commit**

```bash
git add docs/observability.md docs/adr/0018-production-probe.md docs/adr/README.md src/lib/overview/adr.ts docs/logging.md docs/workflows.md docs/overview.md AGENTS.md
git commit -m "docs: the production probe, its runbook and ADR-018 (#223)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```
