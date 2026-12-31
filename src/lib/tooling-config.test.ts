// The build, test and CI settings read as data, and the small scripts and shell steps among them run: what the merge
// gate and the checks hold the repository to.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import config from '../../vitest.config.ts';
import { COVERAGE_FLOOR_LINES } from './overview/quality.ts';

const root = path.join(import.meta.dirname, '../..');
const read = (file: string): string => readFileSync(path.join(root, file), 'utf8');
const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
const ci = read('.github/workflows/ci.yml');

/** The text of a job in ci.yml, from its name to the next job. */
function job(name: string): string {
	const start = ci.indexOf(`\n  ${name}:\n`);
	if (start === -1) throw new Error(`no job ${name}`);
	const next = ci.slice(start + 1).search(/\n {2}[\w-]+:\n/);
	return next === -1 ? ci.slice(start) : ci.slice(start, start + 1 + next);
}

let dir = '';
afterEach(() => {
	if (dir) rmSync(dir, { recursive: true, force: true });
	dir = '';
});

describe('check:ts-only', { timeout: 60_000 }, () => {
	/** Runs the script in a fresh repository holding `files`, all tracked. */
	function checkTsOnly(files: Record<string, string>): { status: number | null; stderr: string } {
		dir = mkdtempSync(path.join(tmpdir(), 'ts-only-'));
		const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, stdio: 'ignore' });
		git('init', '-q');
		for (const [file, text] of Object.entries(files)) {
			mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
			writeFileSync(path.join(dir, file), text);
		}
		git('add', '-A');
		const run = spawnSync(process.execPath, [path.join(root, 'scripts/check-no-js.ts')], {
			cwd: dir,
			encoding: 'utf8'
		});
		rmSync(dir, { recursive: true, force: true });
		dir = '';
		return { status: run.status, stderr: run.stderr };
	}

	it('fails on a tracked .js, .mjs, .cjs or .jsx file and on a Svelte script without lang="ts"', () => {
		expect(pkg.scripts['check:ts-only']).toBe('node scripts/check-no-js.ts');
		const fine = { 'a.ts': '', 'B.svelte': '<script lang="ts"></script>\n<script module lang=\'ts\'></script>' };
		expect(checkTsOnly(fine).status).toBe(0);
		for (const file of ['x.js', 'src/x.mjs', 'x.cjs', 'x.jsx']) {
			const run = checkTsOnly({ ...fine, [file]: '' });
			expect({ file, status: run.status }).toEqual({ file, status: 1 });
			expect(run.stderr).toContain(`${file}: JavaScript file`);
		}
		const plain = checkTsOnly({ ...fine, 'C.svelte': '<script>\n</script>' });
		expect(plain.status).toBe(1);
		expect(plain.stderr).toContain('C.svelte: <script> is missing lang="ts"');
	});
});

describe('the static checks', () => {
	it('type-check with strict and noUncheckedIndexedAccess, and lint with strictTypeChecked and max-statements at 40', () => {
		const tsconfig = read('tsconfig.json');
		expect(tsconfig).toMatch(/"strict": true/);
		expect(tsconfig).toMatch(/"noUncheckedIndexedAccess": true/);
		expect(pkg.scripts.check).toMatch(/svelte-check --tsconfig \.\/tsconfig\.json$/);
		const eslint = read('eslint.config.ts');
		expect(eslint).toMatch(/^\s*ts\.configs\.strictTypeChecked,$/m);
		expect(eslint).toContain("'max-statements': ['error', 40]");
		expect(pkg.scripts.lint).toMatch(/ eslint .* \.$/);
		// a step without continue-on-error fails the job on any error it reports
		expect(job('static')).toMatch(/- id: check\n\s+run: pnpm run check\n\s+- id: lint\n\s+run: pnpm run lint\n/);
		expect(job('static')).not.toMatch(/continue-on-error/);
	});

	it('hold every file to Biome except what biome.json leaves out', () => {
		expect(pkg.scripts['format:check']).toBe('biome format .');
		expect(pkg.scripts.format).toBe('biome format --write .');
		const biome = JSON.parse(read('biome.json')) as {
			files: { includes: string[] };
			linter: { enabled: boolean };
			assist: { enabled: boolean };
			html: { experimentalFullSupportEnabled: boolean; formatter: { enabled: boolean } };
		};
		expect(biome.linter.enabled).toBe(false);
		expect(biome.assist.enabled).toBe(false);
		// Without the experimental full support Biome formats only a .svelte file's script, not its markup and style.
		expect(biome.html.experimentalFullSupportEnabled).toBe(true);
		expect(biome.html.formatter.enabled).toBe(true);
		// Biome answers whether it would format a path, but only for a file that exists, so each probe path is created
		// as an empty file in a scratch directory that holds a copy of biome.json.
		const dir = mkdtempSync(path.join(tmpdir(), 'biome-ignore-'));
		try {
			const { $schema: _schema, ...copy } = JSON.parse(read('biome.json')) as Record<string, unknown>;
			copy.vcs = { enabled: false }; // the scratch directory has no .gitignore for useIgnoreFile to read
			writeFileSync(path.join(dir, 'biome.json'), JSON.stringify(copy));
			const ignored = (file: string): boolean => {
				mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
				writeFileSync(path.join(dir, file), '');
				return spawnSync(path.join(root, 'node_modules/.bin/biome'), ['format', `--stdin-file-path=${file}`], {
					cwd: dir,
					input: '',
					encoding: 'utf8'
				}).stderr.includes('is ignored');
			};
			const excluded = biome.files.includes
				.filter((glob) => glob.startsWith('!'))
				.map((glob) => glob.slice(1).replace('**/*', 'x').replace('/**', '/x.ts'));
			expect(biome.files.includes).toEqual([
				'**',
				'!package.json',
				'!pnpm-lock.yaml',
				'!src/lib/data/**',
				'!src/lib/styles/generated/**',
				'!docs/api/**',
				'!static/**',
				'!**/*.md'
			]);
			expect(excluded).toHaveLength(7);
			for (const file of excluded) expect({ file, ignored: ignored(file) }).toEqual({ file, ignored: true });
			for (const file of ['src/lib/at.ts', 'src/routes/+layout.svelte', 'vercel.json', '.github/workflows/ci.yml'])
				expect({ file, ignored: ignored(file) }).toEqual({ file, ignored: false });
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	it('fail on a declared dependency nothing uses or a used one not declared, with each exception in knip.jsonc', () => {
		expect(pkg.scripts.deps).toBe('knip --dependencies --no-progress');
		expect(job('static')).toMatch(/^\s+- run: pnpm run deps$/m);
		// The exceptions are pinned: a new one is a decision, made here and explained in knip.jsonc.
		const knip = JSON.parse(read('knip.jsonc').replace(/^\s*\/\/.*$/gm, '')) as { ignoreDependencies: string[] };
		expect(knip.ignoreDependencies).toEqual(['@jan-ru/design-tokens', 'mermaid']);
		// The same command over a scratch package that declares one dependency it never imports and imports one it
		// never declares fails, naming both.
		dir = mkdtempSync(path.join(tmpdir(), 'knip-'));
		writeFileSync(
			path.join(dir, 'package.json'),
			JSON.stringify({ name: 'scratch', type: 'module', main: 'index.ts', dependencies: { 'left-pad': '1.3.0' } })
		);
		writeFileSync(path.join(dir, 'index.ts'), "import { marked } from 'marked';\nexport const html = marked('x');\n");
		const result = spawnSync(path.join(root, 'node_modules/.bin/knip'), ['--dependencies', '--no-progress'], {
			cwd: dir,
			encoding: 'utf8'
		});
		expect(result.status).toBe(1);
		expect(result.stdout).toMatch(/Unused dependencies \(1\)\s+left-pad/);
		expect(result.stdout).toMatch(/Unlisted dependencies \(1\)\s+marked/);
	}, 60_000);

	it('fail coverage of src/lib below 95 statements, 85 branches, 95 functions or 95 lines, the floor the overview shows', () => {
		const coverage = config.test?.coverage as { include?: string[]; thresholds?: Record<string, number> } | undefined;
		expect(coverage?.include).toEqual(['src/lib/**/*.ts']);
		expect(coverage?.thresholds).toEqual({ statements: 95, branches: 85, functions: 95, lines: 95 });
		expect(COVERAGE_FLOOR_LINES).toBe(coverage?.thresholds?.lines);
		expect(pkg.scripts['test:coverage']).toMatch(/vitest run --coverage$/);
		expect(job('unit')).toMatch(/run: pnpm run test:coverage /);
	});
});

describe('the browser tests', () => {
	const smoke = read('e2e/smoke.spec.ts');

	it('load every public page and fail on a status but 200, a page or console error, or a serious axe violation', () => {
		// the public pages are the ISR-cached ones, which use isrConfig
		const routes = readdirSync(path.join(root, 'src/routes'), { recursive: true, encoding: 'utf8' })
			.filter((file) => file.endsWith('+page.server.ts'))
			.filter((file) => read(path.join('src/routes', file)).includes('isrConfig'))
			.map((file) => `/${path.dirname(file).replace(/\\/g, '/')}`.replace(/\/\([^)]+\)/g, '').replace(/^\/\.$/, '/'))
			.sort();
		const listed = /const PUBLIC_PAGES = \[([^\]]*)\]/.exec(smoke)?.[1] ?? '';
		const pages = [...listed.matchAll(/'([^'?]+)[^']*'/g)].map((m) => m[1] ?? '');
		expect([...new Set(pages)].sort()).toEqual(routes);
		const loop = smoke.slice(smoke.indexOf('for (const path of PUBLIC_PAGES)'));
		expect(loop).toMatch(/const errors = watchErrors\(page\);/);
		expect(loop).toMatch(/expect\(response\?\.status\(\)\)\.toBe\(200\);/);
		expect(loop).toMatch(/await expectAccessible\(page\);\n\s+expect\(errors\)\.toEqual\(\[\]\);/);
		expect(smoke).toMatch(/page\.on\('pageerror'/);
		expect(smoke).toMatch(/message\.type\(\) === 'error'/);
		expect(smoke).toMatch(/v\.impact === 'serious' \|\| v\.impact === 'critical'/);
		expect(read('playwright.config.ts')).toMatch(/projects: \[\{ name: 'chromium'/);
	});
});

describe('the merge gate', { timeout: 60_000 }, () => {
	it('is the job test, which passes only when static, unit and e2e all succeeded', () => {
		const gate = job('test');
		expect(gate).toMatch(/if: always\(\)\n\s+needs: \[static, unit, e2e\]\n/);
		const script = gate
			.slice(gate.indexOf('run: |') + 'run: |'.length)
			.split('\n')
			.filter((l) => l.startsWith('          '))
			.map((l) => l.slice(10))
			.join('\n');
		const passes = (STATIC: string, UNIT: string, E2E: string) =>
			spawnSync('bash', ['-e', '-c', script], { env: { ...process.env, STATIC, UNIT, E2E } }).status === 0;
		expect(passes('success', 'success', 'success')).toBe(true);
		for (const other of ['failure', 'cancelled', 'skipped']) {
			expect(passes(other, 'success', 'success'), `static ${other}`).toBe(false);
			expect(passes('success', other, 'success'), `unit ${other}`).toBe(false);
			expect(passes('success', 'success', other), `e2e ${other}`).toBe(false);
		}
	});

	it('runs check, lint, format, ts-only, the feature registry, the production audit and the secret scan in static', () => {
		const runs = [...job('static').matchAll(/^\s+(?:- )?run: (.+)$/gm)].map((m) => m[1]);
		expect(runs).toEqual(
			expect.arrayContaining([
				'pnpm run check',
				'pnpm run lint',
				'pnpm run format:check',
				'pnpm run check:ts-only',
				'pnpm audit --prod --audit-level high'
			])
		);
		expect(job('static')).toMatch(
			/if: github.event_name == 'pull_request'\n\s+uses: jan-ru\/.github\/actions\/gitleaks@/
		);
		// The feature registry is control-tower's released action, pinned by commit with its date tag (its ADR-0038).
		expect(job('static')).toMatch(/uses: jan-ru\/control-tower@[0-9a-f]{40} # \d{4}\.\d{2}\.\d{2}\n/);
	});
});

describe('deploys and docs', () => {
	it("turn off Vercel's deploys of main", () => {
		const vercel = JSON.parse(read('vercel.json')) as { git?: { deploymentEnabled?: Record<string, boolean> } };
		expect(vercel.git?.deploymentEnabled).toEqual({ main: false });
	});

	it('fail the API docs on any TypeDoc warning', () => {
		const typedoc = JSON.parse(read('typedoc.json')) as { treatWarningsAsErrors?: boolean };
		expect(typedoc.treatWarningsAsErrors).toBe(true);
		expect(pkg.scripts.docs).toMatch(/&& typedoc$/);
		expect(read('.github/workflows/docs.yml')).toContain('run: pnpm run docs');
	});
});

describe('the daily report', () => {
	it("is control-tower's shared workflow, which may only read", () => {
		const settings = read('.github/workflows/report.yml')
			.split('\n')
			.map((line) => line.replace(/\s*(?:^|\s)#.*$/, ''))
			.filter((line) => line !== '');
		// The whole file, so no secret, input, trigger or right can be added unseen.
		expect(settings.slice(0, -1)).toEqual([
			'name: Daily report (scheduled)',
			'on:',
			'  schedule:',
			'    - cron: "17 5 * * *"',
			'  workflow_dispatch:',
			'permissions:',
			'  actions: read',
			'  contents: read',
			'  id-token: write',
			'  issues: read',
			'jobs:',
			'  report:'
		]);
		expect(settings.at(-1)).toMatch(
			/^ {4}uses: jan-ru\/control-tower\/\.github\/workflows\/repository-report\.yml@[0-9a-f]{40}$/
		);
	});
});
