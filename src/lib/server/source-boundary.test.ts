import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Every module specifier a file imports with `from '...'`. */
const imports = (relative: string): string[] =>
	[...readFileSync(join(import.meta.dirname, relative), 'utf8').matchAll(/from '([^']+)'/g)].map((m) => m[1] ?? '');

// One test per rule, with literal titles so a spec can cite them; each file is checked softly and named on failure.
describe('source boundaries', () => {
	const SOURCES = {
		fmp: { files: ['fmp.ts', 'fmp-info.ts'], module: /(^|\/)fmp(-info)?(\.ts)?$/ },
		yahoo: { files: ['yahoo.ts', 'yahoo-parse.ts'], module: /(^|\/)yahoo(-parse)?(\.ts)?$/ },
		eulerpool: { files: ['eulerpool.ts', 'eulerpool-parse.ts'], module: /(^|\/)eulerpool(-parse)?(\.ts)?$/ },
		nyu: { files: ['nyu.ts'], module: /(^|\/)nyu(\.ts)?$/ }
	};
	it("no source module imports another source's module", () => {
		for (const [name, source] of Object.entries(SOURCES)) {
			const others = Object.entries(SOURCES).filter(([other]) => other !== name);
			for (const file of source.files) {
				const crossing = imports(file).filter((path) => others.some(([, o]) => o.module.test(path)));
				expect.soft(crossing, file).toEqual([]);
			}
		}
	});
	it('a file that also runs in the browser imports its types from source-data and not from a server module', () => {
		const browser = [
			'../prices.ts',
			'../company.ts',
			'../statements.ts',
			'../components/LineChart.svelte',
			'../components/FinancialTable.svelte',
			'../components/NewsList.svelte',
			'../components/PeersList.svelte',
			'../components/PriceView.svelte',
			'../components/ProfileView.svelte'
		];
		for (const file of browser)
			expect
				.soft(
					imports(file).filter((path) => path.includes('server/')),
					file
				)
				.toEqual([]);
	});
});
