// The supply-chain settings read as data, and the monthly SheetJS check run as check-sheetjs.yml runs it: the script
// with its two sources answered by a stand-in fetch, and the issue step with a stand-in `gh`.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ISSUE_TITLE } from './sheetjs';

const root = path.join(import.meta.dirname, '../..');
const read = (file: string): string => readFileSync(path.join(root, file), 'utf8');
const workflow = read('.github/workflows/check-sheetjs.yml');

let dir = '';
afterEach(() => {
	if (dir) rmSync(dir, { recursive: true, force: true });
	dir = '';
});

/** Runs scripts/check-sheetjs.ts with fetch answering the tags and advisory requests as given. */
function check(tags: { status: number; body: unknown }, found: unknown[] = []) {
	dir = mkdtempSync(path.join(tmpdir(), 'check-sheetjs-'));
	const preload = path.join(dir, 'fetch.mjs');
	writeFileSync(
		preload,
		`const tags = ${JSON.stringify(tags)}, found = ${JSON.stringify(found)};
globalThis.fetch = async (url) => String(url).includes('git.sheetjs.com')
	? new Response(JSON.stringify(tags.body), { status: tags.status })
	: new Response(JSON.stringify(found), { status: 200 });\n`
	);
	const output = path.join(dir, 'output');
	const report = path.join(dir, 'report.md');
	const run = spawnSync(
		process.execPath,
		['--import', `file://${preload.replace(/\\/g, '/')}`, 'scripts/check-sheetjs.ts', report],
		{ cwd: root, encoding: 'utf8', env: { ...process.env, GITHUB_OUTPUT: output, GITHUB_TOKEN: '' } }
	);
	return {
		status: run.status,
		stderr: run.stderr,
		output: existsSync(output) ? readFileSync(output, 'utf8') : '',
		report: existsSync(report)
	};
}

/** The `run: |` block of the issue step, dedented. */
function issueStep(): string {
	const start = workflow.indexOf('      - name: Open or update the issue');
	const lines = workflow.slice(start).split('\n');
	const at = lines.findIndex((l) => l.trim() === 'run: |');
	return lines
		.slice(at + 1)
		.filter((l) => l.startsWith('          '))
		.map((l) => l.slice(10))
		.join('\n');
}

/** Runs the issue step with a stand-in `gh` that answers `issue list` with `open` and logs every call. */
function issue(open: string): string[] {
	dir = mkdtempSync(path.join(tmpdir(), 'gh-'));
	const log = path.join(dir, 'calls');
	writeFileSync(
		path.join(dir, 'gh'),
		`#!/bin/sh\necho "$*" >> "$GH_LOG"\n[ "$1 $2" = "issue list" ] && echo "${open}"\nexit 0\n`,
		{
			mode: 0o755
		}
	);
	const run = spawnSync('bash', ['-e', '-c', `PATH="$GH_DIR:$PATH"\n${issueStep()}`], {
		cwd: dir,
		encoding: 'utf8',
		env: { ...process.env, GH_DIR: dir, GH_LOG: log, TITLE: ISSUE_TITLE }
	});
	expect(run.status, run.stderr).toBe(0);
	return readFileSync(log, 'utf8').trim().split('\n');
}

describe('supply-chain settings', () => {
	it('keep Dependabot from proposing a TypeScript major while svelte-check does not list TypeScript 7 as a peer', () => {
		expect(read('.github/dependabot.yml')).toMatch(
			/dependency-name:\s*"typescript"\s*\n\s*update-types:\s*\["version-update:semver-major"\]/
		);
		const peers = JSON.parse(read('node_modules/svelte-check/package.json')) as {
			peerDependencies: Record<string, string>;
		};
		// when this fails, svelte-check accepts TypeScript 7: the ignore rule can go
		expect(peers.peerDependencies.typescript).not.toMatch(/(^|[^\d.])7/);
	});

	it('pin the SheetJS tarball by its integrity hash in the lockfile, and install with --frozen-lockfile', () => {
		const pkg = JSON.parse(read('package.json')) as { dependencies: Record<string, string> };
		const tarball = pkg.dependencies.xlsx ?? '';
		expect(tarball).toMatch(/^https:\/\/cdn\.sheetjs\.com\/.+\.tgz$/);
		const lock = read('pnpm-lock.yaml');
		expect(lock).toContain(`  xlsx@${tarball}:\n    resolution: {integrity: sha512-`);
		expect(lock).toMatch(
			new RegExp(
				`resolution: \\{integrity: sha512-[A-Za-z0-9+/=]{88}, tarball: ${tarball.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\}`
			)
		);
		for (const file of ['ci.yml', 'release-assets.yml', 'check-data.yml'])
			expect(read(`.github/workflows/${file}`), file).toContain('pnpm install --frozen-lockfile');
	});

	it('give every gitleaks allowlist a description of why its matches are not secrets', () => {
		const config = read('.gitleaks.toml');
		const allowlists = config.split(/^\[\[allowlists\]\]$/m).slice(1);
		for (const list of allowlists) expect(list).toMatch(/^description = "[^"]{20,}"$/m);
		// The plan documents whose placeholder SESSION_SECRET needed an allowlist are gone (#265).
		expect(config).not.toContain('0123456789abcdef');
		expect(config).toMatch(/\[extend\]\nuseDefault = true/);
	});

	it("scan every pull request's added commits with gitleaks in the static job, which test needs", () => {
		const ci = read('.github/workflows/ci.yml');
		const scan = /- name: No secrets in this pull request's commits\n([^]*?)\n {6}- /.exec(ci)?.[1] ?? '';
		expect(scan).toMatch(/if: github.event_name == 'pull_request'/);
		expect(scan).toMatch(/uses: jan-ru\/.github\/actions\/gitleaks@[0-9a-f]{40} /);
		expect(scan).toMatch(
			/scan: commits\n\s+base: \$\{\{ github.event.pull_request.base.sha \}\}\n\s+head: \$\{\{ github.event.pull_request.head.sha \}\}/
		);
		expect(scan).not.toMatch(/continue-on-error/);
		expect(ci.indexOf("- name: No secrets in this pull request's commits")).toBeLessThan(ci.indexOf('\n  unit:'));
		expect(ci).toMatch(/needs: \[static, unit, e2e\]/);
		expect(ci).toMatch(/\[ "\$STATIC" = success \]/);
	});
});

describe('the monthly SheetJS check', { timeout: 60_000 }, () => {
	const installed = (JSON.parse(read('package.json')) as { dependencies: Record<string, string> }).dependencies.xlsx;
	const version = /xlsx-(\d+\.\d+\.\d+)\.tgz$/.exec(installed ?? '')?.[1] ?? '';

	it('says an issue is needed, with its title, only when there is something to do', () => {
		const quiet = check({ status: 200, body: [{ name: `v${version}` }] });
		expect(quiet).toMatchObject({ status: 0, output: `needed=false\ntitle=${ISSUE_TITLE}\n`, report: false });
		const newer = check({ status: 200, body: [{ name: 'v99.0.0' }, { name: `v${version}` }] });
		expect(newer).toMatchObject({ status: 0, output: `needed=true\ntitle=${ISSUE_TITLE}\n`, report: true });
		expect(workflow).toMatch(/- name: Open or update the issue\n\s+if: steps.check.outputs.needed == 'true'\n/);
		expect(workflow).toMatch(/TITLE: \$\{\{ steps.check.outputs.title \}\}/);
	});

	it('fails the run when a source cannot be read', () => {
		const down = check({ status: 503, body: {} });
		expect(down.status).toBe(1);
		expect(down.stderr).toContain('::error::git.sheetjs.com answered 503');
		expect(down.output).toBe('');
		expect(check({ status: 200, body: { message: 'not a list' } }).status).toBe(1);
	});

	it('opens an issue with that title, or comments on the one still open', () => {
		const created = issue('');
		expect(created[1]).toBe(`issue create --title ${ISSUE_TITLE} --label lane:releases --body-file sheetjs-report.md`);
		const commented = issue('42');
		expect(commented[1]).toBe('issue comment 42 --body-file sheetjs-report.md');
	});
});
