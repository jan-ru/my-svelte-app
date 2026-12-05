import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// CI runs the browser tests in Playwright's own container image (#215). The image holds the browsers of one Playwright
// release, so its tag must name the @playwright/test version the lockfile installs: with an older image the tests
// would look for browsers that are not there. Dependabot bumps the package but not the tag, so this fails until the
// tag in ci.yml follows.
const root = path.join(import.meta.dirname, '../..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');
// The version pnpm-lock.yaml records for the project's own @playwright/test (under `importers`, `.`).
const lockEntry = /\n {6}'@playwright\/test':\n {8}specifier: [^\n]+\n {8}version: ([^\s(]+)/.exec(
	read('pnpm-lock.yaml')
);

describe('Playwright image pin', () => {
	const installed = lockEntry?.[1];
	const images = [...read('.github/workflows/ci.yml').matchAll(/mcr\.microsoft\.com\/playwright:v([\d.]+)-/g)].map(
		(m) => m[1]
	);

	it('finds the installed version and the image in ci.yml', () => {
		expect(installed).toMatch(/^\d+\.\d+\.\d+$/);
		expect(images.length).toBeGreaterThan(0);
	});
	it('uses the image of the installed @playwright/test version', () => {
		for (const image of images) expect(image).toBe(installed);
	});
});
