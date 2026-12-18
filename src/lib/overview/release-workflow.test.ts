// release-assets.yml, read as data. The `plan` step's shell script is run with bash for each kind of trigger; the
// rest is checked on the workflow's text: which steps may fail, and what the release waits for.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.join(import.meta.dirname, '../../..');
const workflow = readFileSync(path.join(root, '.github/workflows/release-assets.yml'), 'utf8');

/** The text of a job: from its `  name:` line to the next job. */
function job(name: string): string {
	const start = workflow.indexOf(`\n  ${name}:\n`);
	if (start === -1) throw new Error(`no job ${name}`);
	const next = workflow.slice(start + 1).search(/\n {2}[\w-]+:\n/);
	return next === -1 ? workflow.slice(start) : workflow.slice(start, start + 1 + next);
}

/** The steps of a job, each as its text from `      - ` to the next step. */
const steps = (name: string): string[] =>
	job(name)
		.split(/\n {6}- /)
		.slice(1);
/** The one step of a job whose `id:` or `name:` is `key`. */
function step(jobName: string, key: string): string {
	const found = steps(jobName).filter((s) => new RegExp(`^(?:\\s*)(?:id|name): ${key}$`, 'm').test(`  ${s}`));
	if (found.length !== 1) throw new Error(`${String(found.length)} steps ${key} in ${jobName}`);
	return found[0] ?? '';
}
/** The `run: |` block of a step, dedented. */
function script(text: string): string {
	const lines = text.split('\n');
	const at = lines.findIndex((l) => /^\s*run: \|$/.test(l));
	const body = lines.slice(at + 1);
	const indent = /^\s*/.exec(body[0] ?? '')?.[0].length ?? 0;
	const end = body.findIndex((l) => l.trim() !== '' && (/^\s*/.exec(l)?.[0].length ?? 0) < indent);
	return (end === -1 ? body : body.slice(0, end)).map((l) => l.slice(indent)).join('\n');
}

/** Runs the plan step as Actions would, and returns its exit status and outputs. */
function plan(env: Record<string, string>): { status: number | null; tag?: string; publish?: string } {
	const dir = mkdtempSync(path.join(tmpdir(), 'plan-'));
	const output = path.join(dir, 'output');
	try {
		const run = spawnSync('bash', ['-e', '-c', script(step('plan', 'plan'))], {
			env: { ...process.env, ...env, GITHUB_OUTPUT: output },
			encoding: 'utf8'
		});
		const outputs = run.status === 0 ? readFileSync(output, 'utf8') : '';
		const value = (key: string) => new RegExp(`^${key}=(.*)$`, 'm').exec(outputs)?.[1];
		return { status: run.status, tag: value('tag'), publish: value('publish') };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

describe('release-assets.yml', { timeout: 60_000 }, () => {
	it('publishes a tag push, previews a pull request, publishes a manual run only with dry_run off, and fails a tag that is not YYYY.0M.0D', () => {
		expect(plan({ EVENT: 'push', REF_NAME: '2026.12.09' })).toEqual({ status: 0, tag: '2026.12.09', publish: 'true' });
		expect(plan({ EVENT: 'pull_request', REF_NAME: '262/merge' })).toEqual({ status: 0, tag: '', publish: 'false' });
		const manual = { EVENT: 'workflow_dispatch', INPUT_TAG: '2026.12.05' };
		expect(plan({ ...manual, INPUT_DRY_RUN: 'true' })).toEqual({ status: 0, tag: '2026.12.05', publish: 'false' });
		expect(plan({ ...manual, INPUT_DRY_RUN: 'false' })).toEqual({ status: 0, tag: '2026.12.05', publish: 'true' });
		for (const tag of ['v1.0', '2026.1.5', '2026.12.09-rc', '1999.01.01'])
			expect(plan({ EVENT: 'workflow_dispatch', INPUT_TAG: tag, INPUT_DRY_RUN: 'false' }).status, tag).toBe(1);
		expect(workflow).toMatch(/on:\n {2}push:\n {4}tags:\n {6}- "20\[0-9\]\[0-9\]\.\[0-9\]\[0-9\]\.\[0-9\]\[0-9\]"/);
	});

	it('builds the assets, both overview PDFs among them, at the tag even when a check or test fails, and releases them only after build succeeds', () => {
		for (const id of ['check', 'lint', 'unit', 'e2e', 'lighthouse'])
			expect(step('build', id), id).toMatch(/continue-on-error: true/);
		expect(step('build', 'metrics.json')).toMatch(/node scripts\/build-metrics.ts reports > assets\/metrics.json/);
		expect(step('build', 'lighthouse.json')).toMatch(/--out assets\/lighthouse.json/);
		expect(step('build', 'sbom.cdx.json')).toMatch(/mv "\$RUNNER_TEMP\/sbom.cdx.json" assets\/sbom.cdx.json/);
		expect(step('build', 'The overview PDF')).toMatch(/--out "assets\/my-svelte-app-overview-\$TAG.pdf"/);
		// the shared overview of jan-ru/control-tower beside it, pinned by commit, into the same assets
		expect(step('build', 'The shared release overview')).toMatch(
			/uses: jan-ru\/control-tower\/overview@[0-9a-f]{40} [\s\S]*preview: \$\{\{ env.TAG == '' \}\}/
		);
		expect(step('build', 'Attach the shared release overview')).toMatch(
			/assets\/my-svelte-app-release-overview-\$\{TAG:-preview\}.pdf/
		);
		expect(job('build')).toMatch(/name: release-assets\n\s+path: assets\//);
		const release = job('release');
		expect(release).toMatch(/needs: \[plan, build\]/);
		// no always() or !cancelled(): the job runs only when `build` succeeded
		expect(release).toMatch(/if: needs.plan.outputs.publish == 'true'\n/);
		expect(release).toMatch(/uses: jan-ru\/.github\/.github\/workflows\/release.yml@[0-9a-f]{40} /);
		expect(release).toMatch(/assets-artifact: release-assets/);
	});

	it('keeps the SBOM of every dependency only when it is a CycloneDX document with components, and goes on without it', () => {
		const sbom = step('build', 'sbom.cdx.json');
		expect(sbom).toMatch(/continue-on-error: true/);
		const run = script(sbom);
		expect(run).toMatch(/sbom --sbom-format cyclonedx --lockfile-only >/);
		expect(run).not.toMatch(/--prod|--dev/);
		const check = run.indexOf(`jq -e '.bomFormat == "CycloneDX" and (.components | length) > 0'`);
		expect(check).toBeGreaterThan(-1);
		expect(check).toBeLessThan(run.indexOf('mv "$RUNNER_TEMP/sbom.cdx.json" assets/sbom.cdx.json'));
		// the PDFs and the upload do not depend on it: the shared overview takes it only when it was written
		expect(step('build', 'The overview PDF')).not.toMatch(/sbom/);
		expect(script(step('build', 'shared'))).toMatch(/if \[ -f assets\/sbom.cdx.json \]; then echo "sbom=/);
	});
});
