// scripts/build-companies.ts, run as `pnpm run build:companies` does, on a small workbook in a temporary directory.
// The script writes src/lib/data/companies.json under its working directory, so the real file is never touched.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';

const SCRIPT = join(import.meta.dirname, '..', '..', 'scripts', 'build-companies.ts');
const HEADER = [
	'Company Name',
	'Exchange:Ticker',
	'Industry Group',
	'Primary Sector',
	'SIC Code',
	'Country',
	'Broad Group',
	'Sub Group'
];

let dir = '';
afterEach(() => {
	if (dir) rmSync(dir, { recursive: true, force: true });
	dir = '';
});

/** Writes a workbook with the given sheet and runs the script on it; the output file, if any, and the exit status. */
function build(sheetName: string, rows: readonly (readonly (string | number | null)[])[]) {
	dir = mkdtempSync(join(tmpdir(), 'build-companies-'));
	const book = XLSX.utils.book_new();
	XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([HEADER, ...rows]), sheetName);
	const input = join(dir, 'indname.xls');
	writeFileSync(input, XLSX.write(book, { type: 'buffer', bookType: 'biff8' }) as Buffer);
	const run = spawnSync(process.execPath, [SCRIPT, input], { cwd: dir, encoding: 'utf8' });
	const read = (): unknown => JSON.parse(readFileSync(join(dir, 'src', 'lib', 'data', 'companies.json'), 'utf8'));
	return { status: run.status, stderr: run.stderr, read };
}

describe('build-companies', () => {
	it('dictionary-codes the sheet into companies.json, sorted by name, with cleaned text and SIC codes', () => {
		const { status, read } = build('By industry', [
			['Zeta  Corp (NYSE:ZET)', 'NYSE:ZET', 'Steel', 'Materials', 3312, 'United States', 'US', 'United States'],
			[
				'Alpha AG',
				'XTRA:ALP',
				' Software (System & Application) ',
				'Information Technology',
				'7372',
				'Germany',
				'Europe',
				'Western Europe'
			],
			['Beta SA', 'ENXTPA:BET', 'Steel', 'Materials', 'n/a', 'France', 'Europe', 'Western Europe'],
			['', 'NYSE:NONE', 'Steel', 'Materials', 100, 'United States', 'US', 'United States'],
			['No industry Ltd', 'LSE:NOI', null, 'Materials', 100, 'United Kingdom', 'Europe', 'Western Europe'],
			['Gamma Inc', 'NasdaqGS:GAM', 'Steel', 'Materials', 331, 'United States', 'US', 'United States']
		]);
		expect(status).toBe(0);
		expect(read()).toEqual({
			generated: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
			industries: ['Steel', 'Software (System & Application)'],
			countries: ['United States', 'Germany', 'France'],
			groups: ['US', 'Europe'],
			sectors: ['Materials', 'Information Technology'],
			subGroups: ['United States', 'Western Europe'],
			companies: [
				['Alpha AG', 'XTRA:ALP', '7372', 1, 1, 1, 1, 1],
				['Beta SA', 'ENXTPA:BET', '', 0, 2, 1, 0, 1],
				['Gamma Inc', 'NasdaqGS:GAM', '0331', 0, 0, 0, 0, 0],
				['Zeta Corp (NYSE:ZET)', 'NYSE:ZET', '3312', 0, 0, 0, 0, 0]
			]
		});
	});

	it('fails without a "By industry" sheet', () => {
		const { status, stderr } = build('Sheet1', []);
		expect(status).toBe(1);
		expect(stderr).toContain('No "By industry" sheet');
	});
});
