import { describe, expect, it } from 'vitest';
import pkg from '../../package.json';
import { advisories, installedVersion, newestTag, sheetjsReport } from './sheetjs.ts';

const ADVISORY = {
	id: 'GHSA-aaaa-bbbb-cccc',
	severity: 'high',
	url: 'https://github.com/advisories/GHSA-aaaa-bbbb-cccc'
};

describe('installedVersion', () => {
	it('reads the version from the CDN tarball URL in package.json', () => {
		expect(installedVersion(pkg.dependencies.xlsx)).toMatch(/^\d+\.\d+\.\d+$/);
		expect(installedVersion('https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz')).toBe('0.20.3');
	});
	it('gives undefined for anything else, such as an npm range', () => {
		expect(installedVersion('^0.18.5')).toBeUndefined();
	});
});

describe('newestTag', () => {
	it('picks the highest release, whatever the order, comparing numerically', () => {
		const tags = [{ name: 'v0.9.12' }, { name: 'v0.20.3' }, { name: 'v0.20.10' }, { name: 'v0.19.3' }];
		expect(newestTag(tags)).toBe('0.20.10');
	});
	it('skips pre-releases and malformed entries', () => {
		expect(newestTag([{ name: 'v0.21.0-beta.1' }, { name: 7 }, null, { name: 'v0.20.3' }])).toBe('0.20.3');
	});
	it('gives undefined when the response is not a list of tags', () => {
		expect(newestTag({ message: 'rate limited' })).toBeUndefined();
		expect(newestTag([])).toBeUndefined();
	});
});

describe('advisories', () => {
	it('keeps the id, severity and link', () => {
		const data = [{ ghsa_id: ADVISORY.id, severity: 'high', html_url: ADVISORY.url, summary: 'ignored' }];
		expect(advisories(data)).toEqual([ADVISORY]);
	});
	it('marks a missing severity as unknown and skips entries without an id or link', () => {
		expect(advisories([{ ghsa_id: 'GHSA-x', html_url: 'u' }, { ghsa_id: 'GHSA-y' }])).toEqual([
			{ id: 'GHSA-x', severity: 'unknown', url: 'u' }
		]);
	});
	it('gives undefined when the response is not a list', () => {
		expect(advisories({ message: 'Bad credentials' })).toBeUndefined();
	});
});

describe('sheetjsReport', () => {
	it('needs nothing when the newest release is installed and has no advisories', () => {
		const report = sheetjsReport('0.20.3', '0.20.3', []);
		expect(report.needed).toBe(false);
		expect(report.summary).toBe('xlsx 0.20.3 is the newest release and has no advisories');
	});
	it('asks for an upgrade when a newer release is out', () => {
		const report = sheetjsReport('0.20.3', '0.20.10', []);
		expect(report.needed).toBe(true);
		expect(report.body).toContain('A newer release is out: 0.20.3 → 0.20.10.');
		expect(report.body).toContain('## Upgrade steps');
	});
	it('asks for a review when an advisory affects the installed version, and links it', () => {
		const report = sheetjsReport('0.20.3', '0.20.3', [ADVISORY]);
		expect(report.needed).toBe(true);
		expect(report.summary).toBe('xlsx 0.20.3: newest, 1 advisories');
		expect(report.body).toContain('1 advisory affects xlsx 0.20.3:');
		expect(report.body).toContain(`[${ADVISORY.id}](${ADVISORY.url}) (high)`);
	});
	it('does not call an older tag newer', () => {
		expect(sheetjsReport('0.20.3', '0.19.3', []).needed).toBe(false);
	});
});
