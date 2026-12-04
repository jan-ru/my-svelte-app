// Lighthouse scores per page (#224): writes lighthouse.json from a run's results and, with --against, compares them
// with a release's lighthouse.json.
//
//   node scripts/lighthouse-report.ts <lhr-dir> [--out lighthouse.json] [--against latest|<tag>]
//
// <lhr-dir> holds the `lhr-*.json` that `lhci collect` wrote (.lighthouseci). The comparison goes to the job summary
// ($GITHUB_STEP_SUMMARY, or stdout locally), and each regression becomes a warning annotation; it never fails the run,
// because Lighthouse is not a gate. A release without a lighthouse.json (the ones before #224) leaves nothing to
// compare with. Reads the release through `gh` (GH_TOKEN in CI).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import {
	compareLighthouse,
	comparisonMarkdown,
	pagesFromResults,
	type LighthouseReport
} from '../src/lib/lighthouse.ts';
import { releaseLighthouse } from './release-lighthouse.ts';

const { values, positionals } = parseArgs({
	allowPositionals: true,
	options: { out: { type: 'string' }, against: { type: 'string' } }
});
const dir = positionals[0];
if (!dir) {
	console.error('usage: node scripts/lighthouse-report.ts <lhr-dir> [--out lighthouse.json] [--against latest|<tag>]');
	process.exit(2);
}

const git = (args: readonly string[]): string => execFileSync('git', args, { encoding: 'utf8' }).trim();
const gh = (args: readonly string[]): string =>
	execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

const results = fs.existsSync(dir)
	? fs
			.readdirSync(dir)
			.filter((name) => /^lhr-.*\.json$/.test(name))
			.map((name) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')) as unknown)
	: [];
const pages = pagesFromResults(results);
if (pages.length === 0) {
	console.error(`::error::No Lighthouse results with scores in ${dir}`);
	process.exit(1);
}

const report: LighthouseReport = {
	version: 1,
	commit: process.env.GITHUB_SHA ?? git(['rev-parse', 'HEAD']),
	ref: process.env.GITHUB_REF ?? git(['rev-parse', '--abbrev-ref', 'HEAD']),
	measured_at: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
	pages
};
if (values.out) fs.writeFileSync(values.out, `${JSON.stringify(report, null, '\t')}\n`);

if (values.against) {
	const tag =
		values.against === 'latest' ? gh(['release', 'view', '--json', 'tagName', '--jq', '.tagName']) : values.against;
	const previous = releaseLighthouse(tag);
	const comparison = compareLighthouse(pages, previous);
	const markdown = comparisonMarkdown(comparison, previous ? tag : undefined);
	if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown);
	else process.stdout.write(markdown);
	for (const regression of comparison.regressions) {
		console.error(process.env.GITHUB_ACTIONS ? `::warning::Lighthouse: ${regression}` : `regression: ${regression}`);
	}
}
