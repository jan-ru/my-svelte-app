// scripts/probe.ts run as probe.yml runs it, in a scratch directory with its own probe.config.json and a stand-in
// fetch; and probe.yml and the release step in release-assets.yml read as data.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const root = path.join(import.meta.dirname, '../../..');
const read = (file: string): string => readFileSync(path.join(root, file), 'utf8');

const CONFIG = {
	enabled: true,
	base_url: 'https://probe.example',
	pages: ['/', '/financials'],
	timeout_ms: 300,
	slow_ms: 200,
	attempts: 1,
	retry_delay_s: 1,
	alert: true,
	keep_results: true,
	release_summary: true
};

let dir = '';
afterEach(() => {
	if (dir) rmSync(dir, { recursive: true, force: true });
	dir = '';
});

interface Call {
	readonly url: string;
	readonly method: string | null;
	readonly redirect: string | null;
	readonly signal: boolean;
	readonly headers: Record<string, string>;
	readonly credentials: string | null;
}

/**
 * Runs the script with `config` and a fetch that answers each path by `answer`: a status, `hang` (wait for the abort
 * signal) or `fail` (a network error). Returns the exit status, output, the requests made and the result file.
 */
function probe(config: object, answer: Record<string, number | 'hang' | 'fail'>) {
	dir = mkdtempSync(path.join(tmpdir(), 'probe-'));
	writeFileSync(path.join(dir, 'probe.config.json'), JSON.stringify(config));
	const calls = path.join(dir, 'calls.jsonl');
	const preload = path.join(dir, 'fetch.mjs');
	writeFileSync(
		preload,
		`import { appendFileSync } from 'node:fs';
const answer = ${JSON.stringify(answer)};
globalThis.fetch = (url, init = {}) => {
	appendFileSync(${JSON.stringify(calls)}, JSON.stringify({
		url: String(url), method: init.method ?? null, redirect: init.redirect ?? null,
		signal: init.signal instanceof AbortSignal, headers: init.headers ?? {}, credentials: init.credentials ?? null
	}) + '\\n');
	const given = answer[new URL(url).pathname];
	if (given === 'fail') return Promise.reject(new TypeError('fetch failed'));
	// a held timer keeps the process alive, as a real open socket would (AbortSignal.timeout's own timer does not)
	if (given === 'hang') return new Promise((_, reject) => {
		const held = setTimeout(() => {}, 10000);
		init.signal.addEventListener('abort', () => { clearTimeout(held); reject(init.signal.reason); });
	});
	return Promise.resolve(new Response('ok', { status: given }));
};\n`
	);
	const out = path.join(dir, 'probe-result.json');
	const run = spawnSync(
		process.execPath,
		['--import', `file://${preload.replace(/\\/g, '/')}`, path.join(root, 'scripts/probe.ts'), '--out', out],
		{ cwd: dir, encoding: 'utf8', env: { ...process.env, GITHUB_STEP_SUMMARY: '' } }
	);
	return {
		status: run.status,
		stdout: run.stdout,
		stderr: run.stderr,
		calls: existsSync(calls)
			? readFileSync(calls, 'utf8')
					.trim()
					.split('\n')
					.map((line) => JSON.parse(line) as Call)
			: [],
		result: existsSync(out) ? (JSON.parse(readFileSync(out, 'utf8')) as Record<string, unknown>) : undefined
	};
}

describe('scripts/probe.ts', { timeout: 60_000 }, () => {
	it('makes an anonymous GET per page with redirect manual and an abort after timeout_ms, and records only status, time and checks', () => {
		const run = probe(
			{ ...CONFIG, pages: ['/', '/slow', '/gone', '/moved'] },
			{
				'/': 200,
				'/slow': 'hang',
				'/gone': 'fail',
				'/moved': 302
			}
		);
		expect(run.calls.map((c) => c.url).sort()).toEqual(
			['/', '/gone', '/moved', '/slow'].map((p) => `https://probe.example${p}`)
		);
		for (const call of run.calls) {
			expect(call.method ?? 'GET').toBe('GET');
			expect(call.redirect).toBe('manual');
			expect(call.signal).toBe(true);
			expect(call.credentials).toBeNull();
			expect(Object.keys(call.headers).map((h) => h.toLowerCase())).toEqual(['user-agent']);
		}
		const pages = (run.result?.pages ?? []) as Record<string, unknown>[];
		for (const page of pages) expect(Object.keys(page).sort()).toEqual(['checks', 'ms', 'outcome', 'path', 'status']);
		const byPath = Object.fromEntries(pages.map((p) => [p.path, p.status]));
		expect(byPath).toEqual({ '/': 200, '/slow': 'timeout', '/gone': 'network', '/moved': 302 });
		const hung = pages.find((p) => p.path === '/slow');
		expect(hung?.ms).toBeGreaterThanOrEqual(250);
		expect(hung?.ms).toBeLessThan(5000);
	});

	it('exits 0 when off or when nothing lasted, 1 on an incident with alert on, a warning with it off, and 2 on broken settings', () => {
		const off = probe({ ...CONFIG, enabled: false }, {});
		expect({ status: off.status, calls: off.calls.length, result: off.result }).toEqual({
			status: 0,
			calls: 0,
			result: undefined
		});
		expect(probe(CONFIG, { '/': 200, '/financials': 200 }).status).toBe(0);
		const alert = probe(CONFIG, { '/': 200, '/financials': 500 });
		expect(alert.status).toBe(1);
		expect(alert.stderr).toContain('::error::');
		const quiet = probe({ ...CONFIG, alert: false }, { '/': 200, '/financials': 500 });
		expect(quiet.status).toBe(0);
		expect(quiet.stderr).toContain('::warning::');
		const broken = probe({ ...CONFIG, attempts: 9 }, {});
		expect(broken.status).toBe(2);
		expect(broken.stderr).toContain('attempts must be at most 5');
		expect(broken.calls).toEqual([]);
	});

	it('writes the result file only when keep_results is on', () => {
		expect(probe(CONFIG, { '/': 200, '/financials': 200 }).result).toMatchObject({ schema: 1, outcome: 'ok' });
		expect(probe({ ...CONFIG, keep_results: false }, { '/': 200, '/financials': 200 }).result).toBeUndefined();
	});
});

describe('probe.yml', () => {
	it('runs daily at 07:00 UTC and by hand, one at a time, and keeps the result for 90 days even when the run failed', () => {
		const workflow = read('.github/workflows/probe.yml');
		expect(workflow).toMatch(/on:\n {2}schedule:\n {4}- cron: "0 7 \* \* \*"\n {2}workflow_dispatch:\n/);
		expect(workflow).toMatch(/concurrency:\n {2}group: probe\n {2}cancel-in-progress: false\n/);
		expect(workflow).toContain('run: node scripts/probe.ts --out probe-result.json');
		const upload = workflow.slice(workflow.indexOf('actions/upload-artifact@'));
		expect(upload).toMatch(/if: always\(\) && hashFiles\('probe-result.json'\) != ''/);
		expect(upload).toMatch(/name: probe-\$\{\{ github.run_id \}\}-\$\{\{ github.run_attempt \}\}/);
		expect(upload).toMatch(/retention-days: 90\n/);
	});
});

describe('the release step', { timeout: 60_000 }, () => {
	const workflow = read('.github/workflows/release-assets.yml');
	const start = workflow.indexOf('      - name: Production probe since the last release');
	const step = workflow.slice(start, workflow.indexOf('\n      - name:', start + 1));
	const run = step
		.slice(step.indexOf('run: |') + 'run: |'.length)
		.split('\n')
		.filter((l) => l.startsWith('          '))
		.map((l) => l.slice(10))
		.join('\n');

	it('does nothing when release_summary is off or there is no previous release, and never stops the release', () => {
		expect(start).toBeGreaterThan(-1);
		expect(step).toMatch(/continue-on-error: true/);
		dir = mkdtempSync(path.join(tmpdir(), 'release-probe-'));
		const bash = (config: object, git: string) => {
			writeFileSync(path.join(dir, 'probe.config.json'), JSON.stringify(config));
			// jq and git stand-ins: jq reads .release_summary, git describe answers as given
			writeFileSync(
				path.join(dir, 'jq'),
				`#!/bin/sh\nnode -e "process.stdout.write(String(JSON.parse(require('fs').readFileSync('$3','utf8')).release_summary))"\n`,
				{ mode: 0o755 }
			);
			writeFileSync(path.join(dir, 'git'), `#!/bin/sh\n${git}\n`, { mode: 0o755 });
			writeFileSync(path.join(dir, 'gh'), `#!/bin/sh\necho gh >> called\n`, { mode: 0o755 });
			return spawnSync('bash', ['-e', '-c', `PATH="$PWD:$PATH"\n${run}`], {
				cwd: dir,
				encoding: 'utf8',
				env: { ...process.env, TAG: '2026.12.09', RUNNER_TEMP: dir, GITHUB_REPOSITORY: 'o/r' }
			});
		};
		const off = bash({ ...CONFIG, release_summary: false }, 'exit 0');
		expect({ status: off.status, out: off.stdout.trim() }).toEqual({ status: 0, out: 'release_summary is off' });
		const first = bash(CONFIG, '[ "$1" = describe ] && exit 128; exit 0');
		expect({ status: first.status, out: first.stdout.trim() }).toEqual({ status: 0, out: 'no previous release' });
		expect(existsSync(path.join(dir, 'called'))).toBe(false);
		expect(existsSync(path.join(dir, 'reports'))).toBe(false);
	});
});
