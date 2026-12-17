import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { pinnedTag, TOKENS_PACKAGE, tokenFile, tokensPackageDir } from './tokens-source';
import { THEMES } from './tokens-tables';

const root = path.join(import.meta.dirname, '../..');
const readJson = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'));

describe('tokenFile', () => {
	it('finds every theme in the installed design-tokens package', () => {
		const pkg = tokensPackageDir();
		for (const theme of THEMES) {
			const file = tokenFile(theme.slug);
			expect({ slug: theme.slug, exists: existsSync(file) }).toEqual({ slug: theme.slug, exists: true });
			expect(path.relative(pkg, file)).toBe(path.join('design_tokens', 'horizon', `${theme.slug}.tokens.json`));
		}
	});
});

describe('pinnedTag', () => {
	it('reads the tag from a git specifier', () => {
		expect(pinnedTag('github:jan-ru/design-tokens#v0.1.1')).toBe('v0.1.1');
	});
	it('refuses a specifier that pins no tag', () => {
		expect(() => pinnedTag('^0.1.1')).toThrow(/no #tag/);
	});
});

describe('the pinned design-tokens release', () => {
	it('is the version installed, so the tag and the lockfile cannot move apart', () => {
		const manifest = readJson(path.join(root, 'package.json')) as {
			readonly devDependencies: Readonly<Record<string, string>>;
		};
		const installed = readJson(path.join(tokensPackageDir(), 'package.json')) as { readonly version: string };
		const specifier = manifest.devDependencies[TOKENS_PACKAGE] ?? '';
		expect(pinnedTag(specifier)).toBe(`v${installed.version}`);
	});
});
