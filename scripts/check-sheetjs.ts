// Checks SheetJS (`xlsx`, installed from cdn.sheetjs.com) for a newer release and for advisories (#222). Run monthly by
// `check-sheetjs.yml`, which opens or updates an issue when there is something to do; also works locally.
//
//   node scripts/check-sheetjs.ts [report.md]
//
// Writes the issue text to report.md when there is something to do, and `needed=true|false` to $GITHUB_OUTPUT.
// Exits 1 when a source cannot be read, so the failed run reports it rather than passing quietly.
import fs from 'node:fs';
import { ISSUE_TITLE, advisories, installedVersion, newestTag, sheetjsReport } from '../src/lib/sheetjs.ts';

const TAGS_URL = 'https://git.sheetjs.com/api/v1/repos/sheetjs/sheetjs/tags?limit=50';
const ADVISORIES_URL = 'https://api.github.com/advisories?ecosystem=npm&affects=';

const fail = (message: string): never => {
	console.error(`::error::${message}`);
	process.exit(1);
};

const getJson = async (url: string, headers: Record<string, string> = {}): Promise<unknown> => {
	const response = await fetch(url, { headers: { accept: 'application/json', ...headers } });
	if (!response.ok) fail(`${new URL(url).host} answered ${String(response.status)}`);
	return response.json();
};

const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8')) as { dependencies?: Record<string, string> };
const installed = installedVersion(pkg.dependencies?.xlsx ?? '') ?? fail('no CDN version of xlsx in package.json');

const newest = newestTag(await getJson(TAGS_URL)) ?? fail('git.sheetjs.com returned no release tags');
const token = process.env.GITHUB_TOKEN;
const found =
	advisories(await getJson(`${ADVISORIES_URL}xlsx@${installed}`, token ? { authorization: `Bearer ${token}` } : {})) ??
	fail('the GitHub advisory API returned no list');

const report = sheetjsReport(installed, newest, found);
console.log(report.summary);
const out = process.argv[2];
if (out && report.needed) fs.writeFileSync(out, report.body);
if (!out) process.stdout.write(`\n${report.body}`);
if (process.env.GITHUB_OUTPUT) {
	fs.appendFileSync(process.env.GITHUB_OUTPUT, `needed=${String(report.needed)}\ntitle=${ISSUE_TITLE}\n`);
}
