import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// CI runs the browser tests in Playwright's own container image (#215). The image holds the browsers of one Playwright
// release, so its tag must name the @playwright/test version the lockfile installs: with an older image the tests
// would look for browsers that are not there. Dependabot bumps the package but not the tag, so this fails until the
// tag in ci.yml follows.
const root = path.join(import.meta.dirname, '../..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');
const lock = JSON.parse(read('package-lock.json')) as { packages: Record<string, { version?: string } | undefined> };

describe('Playwright image pin', () => {
	const installed = lock.packages['node_modules/@playwright/test']?.version;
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
