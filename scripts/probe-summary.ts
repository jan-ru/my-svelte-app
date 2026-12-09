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
if (unreadable > 0)
	console.error(`::warning::${String(unreadable)} probe result(s) could not be read and were skipped`);
console.error(`probe: ${String(files.length)} result(s) read, ${summary ? String(summary.runs) : '0'} in the window`);
console.log(JSON.stringify(summary ? toExtra(summary) : {}));
