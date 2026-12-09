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
