// e2e/smoke.spec.ts
// Each page loads in a real browser with no script or CSP errors and no serious axe violations.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { textPdf } from '../src/lib/client/testing/pdf';
import { SESSION_COOKIE, createSession } from '../src/lib/server/session';

// These must equal the values in playwright.config.ts.
const SESSION_SECRET = 'e2e-session-secret-0123456789abcdef';
const BYPASS = 'e2e-bypass-token-0123456789abcdefghij';

const PUBLIC_PAGES = [
	'/',
	'/classification',
	'/companies',
	'/countries',
	'/countries?band=2',
	'/industries',
	'/industries?band=2',
	'/about'
] as const;

/** Collect page errors and console errors (a CSP block or a failed hydration shows up as one). */
function watchErrors(page: Page): string[] {
	const errors: string[] = [];
	// Vercel serves its analytics scripts only on Vercel; here they 404
	const offVercel = (url: string, text: string) => url.includes('/_vercel/') || text.includes('/_vercel/');
	page.on('pageerror', (error) => errors.push(error.message));
	page.on('console', (message) => {
		if (message.type() === 'error' && !offVercel(message.location().url, message.text())) errors.push(message.text());
	});
	return errors;
}

async function expectAccessible(page: Page): Promise<void> {
	const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
	const serious = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
	expect(
		serious.map(
			(v) => `${v.id}: ${v.help} (${v.nodes.map((n) => `${n.target.join(' ')} ${n.failureSummary ?? ''}`).join('; ')})`
		)
	).toEqual([]);
}

/** Logs in as the e2e address by setting the signed session and bypass cookies, as the Google callback would. */
async function logIn(page: Page): Promise<void> {
	const session = await createSession(SESSION_SECRET, 'e2e@example.test');
	await page.context().addCookies([
		{ name: SESSION_COOKIE, value: session, domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Lax' },
		{ name: '__prerender_bypass', value: BYPASS, domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Lax' }
	]);
	await page.goto('/financials');
	await expect(page.getByRole('button', { name: 'Log out' })).toBeVisible();
}

for (const path of PUBLIC_PAGES) {
	test(`${path} loads without errors and is accessible`, async ({ page }) => {
		const errors = watchErrors(page);
		const response = await page.goto(path);
		expect(response?.status()).toBe(200);
		await expect(page.locator('h1')).toBeVisible();
		await page.waitForLoadState('networkidle');
		await expectAccessible(page);
		expect(errors).toEqual([]);
	});
}

test('a logged-in classification lookup is accessible and leads to the comparison and the reverse tab', async ({
	page
}) => {
	const errors = watchErrors(page);
	await logIn(page);
	await page.goto('/classification?q=software&code=5829');
	await expect(page.getByRole('heading', { level: 2, name: /5829/ })).toBeVisible();
	await expect(page.getByText(/Best match [\d.]+% · \w+ match/)).toBeVisible();
	await page.waitForLoadState('networkidle');
	await expectAccessible(page);
	await page.getByRole('button', { name: 'Compare selected industries' }).click();
	await expect(page).toHaveURL(/\/\?i=/);
	await page.goto('/classification?dir=reverse');
	await page.getByRole('combobox', { name: 'Industry' }).fill('Software (Internet)');
	await expect(page).toHaveURL(/industry=Software/);
	await expect(page.getByRole('heading', { level: 3, name: /Software \(Internet\)/ })).toBeVisible();
	await expectAccessible(page);
	expect(errors).toEqual([]);
});

test('the menubar is one 44px row on a desktop', async ({ page }) => {
	const errors = watchErrors(page);
	await page.setViewportSize({ width: 1200, height: 900 });
	await page.goto('/about');
	const height = await page
		.getByRole('navigation', { name: 'Main' })
		.evaluate((nav) => nav.getBoundingClientRect().height);
	// 44px plus the 1px bottom border
	expect(height).toBeLessThanOrEqual(45);
	expect(errors).toEqual([]);
});

test('an unknown address shows the site error page', async ({ page }) => {
	const response = await page.goto('/no-such-page');
	expect(response?.status()).toBe(404);
	await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
	await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
});

test('the sign-in starts at Google, and a refused account is told so', async ({ page, request }) => {
	const response = await request.get('/login/google?from=%2Ffinancials', { maxRedirects: 0 });
	expect(response.status()).toBe(303);
	expect(response.headers().location).toMatch(/^https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth\?/);
	await page.goto('/login?error=denied');
	await expect(page.getByRole('alert')).toHaveText('This Google account has no access.');
	await expectAccessible(page);
});

test('logging in opens /financials and logging out locks it again', async ({ page }) => {
	const errors = watchErrors(page);
	await logIn(page);
	await expect(page.getByLabel('Ticker')).toBeVisible();
	await expectAccessible(page);
	await page.getByRole('button', { name: 'Log out' }).click();
	await page.goto('/financials');
	await expect(page.getByRole('note').getByRole('link', { name: 'Log in' })).toBeVisible();
	expect(errors).toEqual([]);
});

test('the menubar login returns to the page it was opened from', async ({ page }) => {
	const errors = watchErrors(page);
	await page.goto('/companies');
	await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Log in' }).click();
	await expect(page).toHaveURL(/\/login\?from=%2Fcompanies$/);
	await expectAccessible(page);
	await expect(page.getByRole('link', { name: 'Sign in with Google' })).toHaveAttribute(
		'href',
		'/login/google?from=%2Fcompanies'
	);
	await logIn(page);
	await page.goto('/companies');
	await expect(page.getByRole('button', { name: 'Log out' })).toBeVisible();
	expect(errors).toEqual([]);
});

test('an uploaded template values a private company', async ({ page }) => {
	const errors = watchErrors(page);
	await logIn(page);
	await page.goto('/financials/valuation');
	const csv = [
		'Company,E2E BV',
		'Currency,EUR',
		'Net debt,0',
		'Year,2024,2025',
		'Type,Actual,Actual',
		'Revenue,100000,110000',
		'EBITDA,20000,22000'
	].join('\n');
	await page
		.getByLabel('Private company')
		.setInputFiles({ name: 'figures.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
	await page.getByRole('button', { name: 'Upload figures' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('E2E BV valuation');
	expect(page.url()).toContain('co=');
	await expectAccessible(page);
	expect(errors).toEqual([]);
});

/** The country tiles of the first treemap on /countries. */
const countryTile = (page: Page, country: string) =>
	page
		.getByRole('group', { name: /^Treemap of/ })
		.first()
		.locator('a.tile', { has: page.locator('title', { hasText: new RegExp(`^${country}:`) }) });

test('clicking a country tile selects it and clicking it again removes it', async ({ page }) => {
	const errors = watchErrors(page);
	await logIn(page);
	await page.goto('/countries');
	await countryTile(page, 'China').click();
	await expect(page).toHaveURL(/\/countries\?country=China$/);
	await expect(page.getByRole('heading', { name: 'Selected countries versus global' })).toBeVisible();
	await countryTile(page, 'Japan').click();
	await expect(page).toHaveURL(/\/countries\?country=China&country=Japan$/);
	await countryTile(page, 'Japan').click();
	await expect(page).toHaveURL(/\/countries\?country=China$/);
	expect(errors).toEqual([]);
});

test('a logged-in browser that lost the bypass cookie gets it back from the Log in link', async ({ page, context }) => {
	await logIn(page);
	await context.clearCookies({ name: '__prerender_bypass' });
	await page.goto('/countries');
	// the anonymous view: no tile selects a country (only the grey "more" tile links, to the next band)
	await expect(countryTile(page, 'China')).toHaveCount(0);
	await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Log in' }).click();
	await expect(page).toHaveURL(/\/countries$/);
	await expect(page.getByRole('button', { name: 'Log out' })).toBeVisible();
	await countryTile(page, 'China').click();
	await expect(page).toHaveURL(/\/countries\?country=China$/);
});

for (const [menu, param] of [
	['Countries', 'country'],
	['Industries', 'industry']
] as const) {
	const query = new RegExp(`\\?${param}=`);
	test(`after opening ${menu} from the menu, clicking a tile selects it`, async ({ page }) => {
		const errors = watchErrors(page);
		await logIn(page);
		// client-side navigation renders the treemap in the browser instead of hydrating server HTML
		await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Explore' }).click();
		await page.getByRole('link', { name: menu, exact: true }).first().click();
		await expect(page.locator('h1')).toHaveText(menu);
		await page.locator(`svg a.tile[href*="?${param}="]`).first().click();
		await expect(page).toHaveURL(query);
		expect(errors).toEqual([]);
	});
}

test('the side menu sits above the page on a phone and beside it from M (#108)', async ({ page }) => {
	const errors = watchErrors(page);
	const boxes = async (width: number) => {
		await page.setViewportSize({ width, height: 900 });
		await page.goto('/countries');
		const menu = await page.locator('.frame > aside').boundingBox();
		const content = await page.locator('.frame > .content').boundingBox();
		if (!menu || !content) throw new Error('layout not found');
		return { menu, content };
	};
	const phone = await boxes(400);
	expect(phone.content.y).toBeGreaterThan(phone.menu.y + phone.menu.height - 1);
	for (const width of [800, 1200, 1600]) {
		const wide = await boxes(width);
		expect(wide.content.x).toBeGreaterThan(wide.menu.x + wide.menu.width);
		expect(Math.abs(wide.content.y - wide.menu.y)).toBeLessThan(2);
	}
	expect(errors).toEqual([]);
});
test('the Home pickers follow the Horizon grid: 4, 8, 12 and 16 columns', async ({ page }) => {
	const errors = watchErrors(page);
	await logIn(page);
	const columnsAt = async (width: number): Promise<number> => {
		await page.setViewportSize({ width, height: 900 });
		await page.goto('/');
		const tracks = await page.locator('.controls').evaluate((el) => getComputedStyle(el).gridTemplateColumns);
		return tracks.split(' ').length;
	};
	expect(await columnsAt(400)).toBe(4);
	expect(await columnsAt(800)).toBe(8);
	expect(await columnsAt(1200)).toBe(12);
	expect(await columnsAt(1600)).toBe(16);
	// the picker widths follow the spans: stacked on a phone, side by side on a wide screen
	await page.setViewportSize({ width: 400, height: 900 });
	await page.goto('/');
	const tops = await page
		.locator('.controls > div')
		.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().top));
	expect(new Set(tops).size).toBe(3);
	await page.setViewportSize({ width: 1600, height: 900 });
	await page.goto('/');
	const wideTops = await page
		.locator('.controls > div')
		.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().top));
	expect(new Set(wideTops).size).toBe(1);
	expect(errors).toEqual([]);
});

test('a client opens from a KvK extract, saves into the PDF and reopens with its settings', async ({ page }) => {
	const errors = watchErrors(page);
	await logIn(page);
	await page.goto('/financials/client');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Client');
	await expectAccessible(page);
	const extract = await textPdf([
		'Uittreksel Handelsregister Kamer van Koophandel',
		'KvK-nummer 12345678',
		'Statutaire naam E2E B.V.',
		'SBI-code: 6201 - Ontwikkelen, produceren en uitgeven van software'
	]);
	await page
		.getByLabel('Client PDF or KvK extract')
		.setInputFiles({ name: 'uittreksel.pdf', mimeType: 'application/pdf', buffer: Buffer.from(extract) });
	await page.getByRole('button', { name: 'Open client' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('E2E B.V.');
	await expect(page.getByText('12345678')).toBeVisible();
	await expectAccessible(page);

	// a setting changed in the address is what Save writes
	await page.goto(`${page.url()}&peer=MSFT`);
	await expect(page.getByText('MSFT')).toBeVisible();
	await expect(page.getByText('Not saved yet: Save client')).toBeVisible();
	// after a reload the tab no longer holds the PDF, so Save asks for it
	await page
		.getByLabel("The client's PDF")
		.setInputFiles({ name: 'uittreksel.pdf', mimeType: 'application/pdf', buffer: Buffer.from(extract) });
	const download = page.waitForEvent('download');
	await page.getByRole('button', { name: 'Save client' }).click();
	const saved = await download;
	expect(saved.suggestedFilename()).toBe('E2E B.V. (valuation).pdf');
	const savedPath = await saved.path();
	await expect(page.getByText('Not saved yet: Save client')).not.toBeVisible();

	// the saved client stays saved through Valuation and back (the canonical round trip)
	await page.getByRole('link', { name: 'Change these on the Valuation page' }).click();
	await expect(page).toHaveURL(/\/financials\/valuation\?/);
	await page.getByRole('link', { name: 'Back to the client' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('E2E B.V.');
	await expect(page.getByText('Not saved yet: Save client')).not.toBeVisible();

	// the bare address would go back to the stored client, so close it first
	await page.getByRole('link', { name: 'Close client' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Client');
	await page.getByLabel('Client PDF or KvK extract').setInputFiles(savedPath);
	await page.getByRole('button', { name: 'Open client' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('E2E B.V.');
	await expect(page.getByText('MSFT')).toBeVisible();
	expect(errors).toEqual([]);
});

test('Save writes into the PDF kept from Open, without asking for it', async ({ page }) => {
	const errors = watchErrors(page);
	await logIn(page);
	await page.goto('/financials/client');
	const extract = await textPdf([
		'Uittreksel Handelsregister Kamer van Koophandel',
		'KvK-nummer 12345678',
		'Statutaire naam Kept B.V.',
		'SBI-code: 6201 - Ontwikkelen, produceren en uitgeven van software'
	]);
	await page
		.getByLabel('Client PDF or KvK extract')
		.setInputFiles({ name: 'uittreksel.pdf', mimeType: 'application/pdf', buffer: Buffer.from(extract) });
	await page.getByRole('button', { name: 'Open client' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Kept B.V.');
	// the tab holds the PDF, so Save does not ask for one
	await expect(page.getByLabel("The client's PDF")).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Save client' })).toBeEnabled();
	const download = page.waitForEvent('download');
	await page.getByRole('button', { name: 'Save client' }).click();
	const saved = await download;
	expect(saved.suggestedFilename()).toBe('Kept B.V. (valuation).pdf');
	const savedPath = await saved.path();

	await page.getByRole('link', { name: 'Close client' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Client');
	await page.getByLabel('Client PDF or KvK extract').setInputFiles(savedPath);
	await page.getByRole('button', { name: 'Open client' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Kept B.V.');
	expect(errors).toEqual([]);
});

test('the open client goes along to Valuation and Industries and comes back changed', async ({ page }) => {
	const errors = watchErrors(page);
	await logIn(page);
	await page.goto('/financials/client');
	const extract = await textPdf([
		'Uittreksel Handelsregister Kamer van Koophandel',
		'KvK-nummer 12345678',
		'Statutaire naam E2E B.V.',
		'SBI-code: 6201 - Ontwikkelen, produceren en uitgeven van software'
	]);
	await page
		.getByLabel('Client PDF or KvK extract')
		.setInputFiles({ name: 'uittreksel.pdf', mimeType: 'application/pdf', buffer: Buffer.from(extract) });
	await page.getByRole('button', { name: 'Open client' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('E2E B.V.');
	await expect(page).not.toHaveURL(/opened=/);

	// Client in the top bar, and the Client menu on the Client page itself
	await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Client' })).toBeVisible();
	const clientMenu = page.getByRole('navigation', { name: 'Client' });
	await expect(clientMenu.getByRole('link', { name: 'Overview' })).toHaveAttribute('aria-current', 'page');

	// Industries: Use for client sets the industry and opens Valuation with it
	await page.goto('/industries?industry=Advertising');
	// the Client menu sits above Explore on Industries, with the client's name and its pages
	await expect(page.getByText('E2E B.V.', { exact: true })).toBeVisible();
	await expect(clientMenu.getByRole('link', { name: 'Overview' })).toHaveAttribute(
		'href',
		/\/financials\/client\?.*case=/
	);
	await expect(clientMenu.getByRole('link', { name: 'Valuation' })).toHaveAttribute(
		'href',
		/\/financials\/valuation\?/
	);
	await page.getByRole('link', { name: 'Use Advertising for E2E B.V.' }).click();
	await expect(page).toHaveURL(/\/financials\/valuation\?.*industry=Advertising/);
	// on Valuation the menu follows the new industry without a reload
	await expect(clientMenu.getByRole('link', { name: 'Valuation' })).toHaveAttribute('aria-current', 'page');
	await expect(clientMenu.getByRole('link', { name: 'Industry' })).toHaveAttribute('href', /industry=Advertising/);
	await expect(page.locator('.client-menu').getByText('Not saved yet', { exact: true })).toBeVisible();
	await expectAccessible(page);

	// back on the Client page, the new industry is there, chosen on Industries, and not saved yet
	await page.getByRole('link', { name: 'Back to the client' }).click();
	await expect(page.getByText(/Advertising.*picked on Industries/)).toBeVisible();
	await expect(page.getByText('Not saved yet: Save client')).toBeVisible();

	// a bare Client address goes to the open client; Close client empties it
	await page.goto('/financials/client');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('E2E B.V.');
	await page.getByRole('link', { name: 'Close client' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Client');
	await page.goto('/industries?industry=Advertising');
	await expect(page.getByRole('link', { name: /^Use .* for / })).toHaveCount(0);
	await expect(page.getByRole('navigation', { name: 'Client' })).toHaveCount(0);
	expect(errors).toEqual([]);
});

test('an anonymous visitor never sees Use for client', async ({ page }) => {
	await page.goto('/industries?industry=Advertising');
	await expect(page.getByRole('link', { name: /^Use .* for / })).toHaveCount(0);
	await expect(page.getByRole('navigation', { name: 'Client' })).toHaveCount(0);
	await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Client' })).toHaveCount(0);
});

// Every view works without JavaScript (docs/financials.md, docs/overview.md): the pages are server-rendered and every control is a
// plain link or form. `javaScriptEnabled: false` turns scripts off in the browser, so nothing here can be hydration.
test.describe('without JavaScript', () => {
	test.use({ javaScriptEnabled: false });

	/** SvelteKit's inline bootstrap script defines a `__sveltekit_*` global; it only exists if scripts ran. */
	const scriptsRan = () => Object.keys(window).some((key) => key.startsWith('__sveltekit'));

	for (const path of PUBLIC_PAGES) {
		test(`${path} shows its heading and the menu`, async ({ page }) => {
			const response = await page.goto(path);
			expect(response?.status()).toBe(200);
			expect(await page.evaluate(scriptsRan), 'scripts must be off for this test to mean anything').toBe(false);
			await expect(page.locator('h1')).toBeVisible();
			await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
		});
	}

	for (const [path, noun] of [
		['/countries', 'countries'],
		['/industries', 'industries']
	] as const) {
		test(`an anonymous visitor zooms ${path} into the smaller ${noun} and back`, async ({ page }) => {
			await page.goto(path);
			const more = page
				.getByRole('group', { name: /^Treemap of/ })
				.first()
				.locator('a.tile', { has: page.locator('title', { hasText: new RegExp(`^\\d+ smaller ${noun}:`) }) });
			await more.click();
			await expect(page).toHaveURL(new RegExp(`${path}\\?band=2$`));
			await expect(page.getByRole('heading', { level: 2, name: /ranked \d+ to \d+/ })).toBeVisible();
			await page.getByRole('link', { name: `◀ Larger ${noun}` }).click();
			await expect(page).toHaveURL(new RegExp(`${path}$`));
		});
	}

	test('the classification search, shown to a logged-in visitor, is a plain GET form', async ({ page }) => {
		await logIn(page);
		await page.goto('/classification');
		await page.getByLabel('Search by SBI 2025 or NACE code, or words').fill('6419');
		await page.getByRole('button', { name: 'Search' }).click();
		await expect(page).toHaveURL(/\/classification\?q=6419/);
		await expect(page.locator('h1')).toBeVisible();
	});

	test('a refused account is told so and a signed session opens /financials', async ({ page }) => {
		await page.goto('/login?error=denied');
		await expect(page.getByRole('alert')).toHaveText('This Google account has no access.');
		await logIn(page);
		await expect(page.getByLabel('Ticker')).toBeVisible();
	});

	test('an uploaded template shows the company figures and the valuation as tables', async ({ page }) => {
		await logIn(page);
		await page.goto('/financials/valuation');
		const csv = [
			'Company,E2E BV',
			'Currency,EUR',
			'Net debt,0',
			'Year,2024,2025',
			'Type,Actual,Actual',
			'Revenue,100000,110000',
			'EBITDA,20000,22000'
		].join('\n');
		await page
			.getByLabel('Private company')
			.setInputFiles({ name: 'figures.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
		await page.getByRole('button', { name: 'Upload figures' }).click();
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('E2E BV valuation');
		const figures = page.getByRole('table').filter({ hasText: 'Revenue' }).first();
		await expect(figures.getByRole('columnheader', { name: /2025/ })).toBeVisible();
		await expect(figures.getByRole('rowheader', { name: 'Revenue' })).toBeVisible();
	});
});
