// Where the Horizon token files are read from: the installed jan-ru/design-tokens package (ADR-020). Imported by
// scripts/build-tokens.ts, which Node runs directly, so it imports nothing through `#lib/`.
import { createRequire } from 'node:module';
import path from 'node:path';

/** The package that ships the Horizon token files, pinned by git tag in `package.json`. */
export const TOKENS_PACKAGE = '@jan-ru/design-tokens';

/** The installed package's directory. */
export function tokensPackageDir(): string {
	return path.dirname(createRequire(import.meta.url).resolve(`${TOKENS_PACKAGE}/package.json`));
}

/** The token file of one theme, e.g. `tokenFile('morning')`. */
export function tokenFile(slug: string): string {
	return path.join(tokensPackageDir(), 'design_tokens', 'horizon', `${slug}.tokens.json`);
}

/** The tag a git specifier pins, e.g. `v0.1.1` from `github:jan-ru/design-tokens#v0.1.1`. */
export function pinnedTag(specifier: string): string {
	const tag = /#(.+)$/.exec(specifier)?.[1];
	if (tag === undefined) throw new Error(`${TOKENS_PACKAGE}: "${specifier}" pins no #tag`);
	return tag;
}
