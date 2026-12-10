import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { GRID } from './tokens-tables';

const styles = path.join(import.meta.dirname, 'styles');
const helper = readFileSync(path.join(styles, 'grid.css'), 'utf8');
const morning = readFileSync(path.join(styles, 'generated/morning.css'), 'utf8');

/** The CSS inside `@media (min-width: <px>px) { ... }`, or `null`. The blocks here do not nest braces beyond one rule. */
function mediaBlock(css: string, px: number): string | null {
	const start = css.indexOf(`@media (min-width: ${px}px) {`);
	if (start === -1) return null;
	const end = css.indexOf('\n}\n', start);
	return css.slice(start, end);
}

const breakpoint = (name: string): number => {
	const match = new RegExp(`--sapBreakpoint_${name}_Min: (\\d+)px;`).exec(morning);
	if (!match?.[1]) throw new Error(`no ${name} breakpoint in morning.css`);
	return Number(match[1]);
};

describe('the grid helper stylesheet', () => {
	it('writes the same breakpoints as the Horizon tokens', () => {
		for (const size of ['M', 'L', 'XL'] as const) expect(mediaBlock(helper, breakpoint(size)), size).not.toBeNull();
	});
	it('has a span class for every column of every size', () => {
		const columns = (size: string): number => GRID.find((g) => g.size === size)?.columns ?? 0;
		// the base classes sit before the first media query: a base span moved into one must fail
		const base = helper.slice(0, helper.indexOf('@media'));
		for (let i = 1; i <= columns('S'); i++)
			expect(base, `.span-${i}`).toContain(`.span-${i} {\n\tgrid-column: span ${i};`);
		expect(base).not.toContain(`.span-${columns('S') + 1} `);
		for (const [prefix, size] of [
			['m', 'M'],
			['l', 'L'],
			['xl', 'XL']
		] as const) {
			const block = mediaBlock(helper, breakpoint(size)) ?? '';
			for (let i = 1; i <= columns(size); i++)
				expect(block, `.span-${prefix}-${i}`).toContain(`.span-${prefix}-${i} {\n\t\tgrid-column: span ${i};`);
			expect(block).not.toContain(`.span-${prefix}-${columns(size) + 1} `);
		}
	});
	it('lays .grid out on the three grid properties, with a gutter between columns', () => {
		expect(helper).toContain('display: grid;');
		expect(helper).toContain('grid-template-columns: repeat(var(--hz-grid-columns), minmax(0, 1fr));');
		expect(helper).toContain('column-gap: var(--hz-grid-gutter);');
	});
	it('puts the full-width default before the span classes so that a span class wins', () => {
		expect(helper.indexOf('.grid > *')).toBeGreaterThan(-1);
		expect(helper.indexOf('.grid > *')).toBeLessThan(helper.indexOf('.span-1 '));
	});
	it('caps the page container at 80rem and reads the grid margin', () => {
		expect(helper).toContain('max-width: 80rem;');
		expect(helper).toContain('padding-inline: var(--hz-grid-margin);');
	});
});

describe('where the grid and the themes are used', () => {
	const root = path.join(import.meta.dirname, '..', '..');
	const read = (file: string): string => readFileSync(path.join(root, file), 'utf8');

	it("gives Home's pickers 4, 8, 12 and 16 columns at 400, 800, 1200 and 1600px wide", () => {
		const generated = read('src/lib/styles/generated/grid.css');
		const base = Number(/:root \{\s*--hz-grid-columns: (\d+);/.exec(generated)?.[1]);
		const steps = [
			...generated.matchAll(/@media \(min-width: (\d+)px\) \{\s*:root \{\s*--hz-grid-columns: (\d+);/g)
		].map((m) => [Number(m[1]), Number(m[2])] as const);
		const columnsAt = (width: number): number =>
			steps.filter(([min]) => width >= min).reduce((_, [, columns]) => columns, base);
		expect([400, 800, 1200, 1600].map(columnsAt)).toEqual([4, 8, 12, 16]);
		expect(helper).toContain('grid-template-columns: repeat(var(--hz-grid-columns), minmax(0, 1fr));');
		// the pickers' container is a .grid, so it takes those columns
		expect(read('src/routes/+page.svelte')).toMatch(
			/<div class="controls grid">\s*<div class="span-4 [^"]*">\s*<IndustryPicker/
		);
	});

	it('loads only Morning, aliases.css and grid.css; Evening and the high-contrast themes are generated but not loaded', () => {
		const layout = read('src/routes/+layout.svelte');
		const imported = [...layout.matchAll(/import '\.\.\/lib\/styles\/generated\/([^']+)';/g)].map((m) => m[1]);
		expect(imported).toEqual(['morning.css', 'aliases.css', 'grid.css']);
		const unused = ['evening.css', 'high-contrast-black.css', 'high-contrast-white.css'];
		for (const file of unused) expect(read(`src/lib/styles/generated/${file}`)).toContain('--sap');
		const sources = readdirSync(path.join(root, 'src'), { recursive: true, encoding: 'utf8' })
			.filter((file) => /\.(ts|svelte|css)$/.test(file) && !file.endsWith('.test.ts'))
			.filter((file) => unused.some((name) => read(path.join('src', file)).includes(name)));
		expect(sources).toEqual([]);
	});
});
