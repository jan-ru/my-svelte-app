// The per-page Lighthouse scores attached to a release as lighthouse.json (#224), read through `gh` (GH_TOKEN in CI).
// Shared by scripts/lighthouse-report.ts and scripts/build-overview.ts.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isLighthouseReport, type PageScores } from '../src/lib/lighthouse.ts';

/** The release's pages; undefined when it has no lighthouse.json (the releases before #224) or it cannot be read. */
export function releaseLighthouse(tag: string): readonly PageScores[] | undefined {
	const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'lighthouse-'));
	try {
		execFileSync('gh', ['release', 'download', tag, '--pattern', 'lighthouse.json', '--dir', temp], {
			stdio: ['ignore', 'ignore', 'pipe']
		});
		const json = JSON.parse(fs.readFileSync(path.join(temp, 'lighthouse.json'), 'utf8')) as unknown;
		return isLighthouseReport(json) ? json.pages : undefined;
	} catch {
		return undefined;
	} finally {
		fs.rmSync(temp, { recursive: true, force: true });
	}
}
