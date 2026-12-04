import { beforeEach, describe, expect, it, vi } from 'vitest';

type Env = Record<
	| 'GOOGLE_CLIENT_ID'
	| 'GOOGLE_CLIENT_SECRET'
	| 'ALLOWED_EMAILS'
	| 'SESSION_SECRET'
	| 'ISR_BYPASS_TOKEN'
	| 'FMP_API_KEY'
	| 'EULERPOOL_API_KEY',
	string | undefined
>;
const env = vi.hoisted((): Env => ({
	GOOGLE_CLIENT_ID: 'id',
	GOOGLE_CLIENT_SECRET: 'cs',
	ALLOWED_EMAILS: 'person@example.test',
	SESSION_SECRET: 's'.repeat(32),
	ISR_BYPASS_TOKEN: 't'.repeat(40),
	FMP_API_KEY: undefined,
	EULERPOOL_API_KEY: undefined
}));
vi.mock('$app/env/private', () => env);
vi.mock('#lib/server/financials', () => ({
	loadFinancials: vi.fn(async () => ({ kind: 'stub' })),
	loadIdentity: vi.fn(async () => null)
}));

import { BYPASS_COOKIE } from '#lib/server/access';
import { loadFinancials, loadIdentity } from '#lib/server/financials';
import { load } from './+page.server';

async function redirected(run: () => unknown): Promise<{ status: number; location: string }> {
	try {
		await run();
	} catch (e) {
		const r = e as { status?: number; location?: string };
		if (typeof r.status === 'number' && typeof r.location === 'string')
			return { status: r.status, location: r.location };
		throw e;
	}
	throw new Error('expected a redirect');
}

beforeEach(() => {
	env.GOOGLE_CLIENT_ID = 'id';
	env.GOOGLE_CLIENT_SECRET = 'cs';
	env.ALLOWED_EMAILS = 'person@example.test';
	env.SESSION_SECRET = 's'.repeat(32);
});

describe('load', () => {
	const run = (query: string, locals: { authed: boolean; interactive: boolean }) => {
		const setHeaders = vi.fn();
		const set = vi.fn();
		return {
			setHeaders,
			set,
			result: () =>
				load({
					locals,
					url: new URL(`http://x.test/financials${query}`),
					setHeaders,
					cookies: { set }
				} as unknown as Parameters<typeof load>[0])
		};
	};

	it('is private and uncached', async () => {
		const { setHeaders, result } = run('', { authed: false, interactive: false });
		await result();
		expect(setHeaders).toHaveBeenCalledWith({ 'cache-control': 'private, no-store' });
	});

	it('hands both API keys to the loader, each under its own name', async () => {
		env.FMP_API_KEY = 'FKEY';
		env.EULERPOOL_API_KEY = 'EKEY';
		try {
			await run('?symbol=ABN.AS&source=eulerpool', { authed: true, interactive: true }).result();
			expect(loadFinancials).toHaveBeenLastCalledWith(
				expect.objectContaining({ authed: true, apiKey: 'FKEY', eulerpoolKey: 'EKEY' })
			);
			// the heading's name and exchange come from the same source, with the same keys
			expect(loadIdentity).toHaveBeenLastCalledWith(
				expect.objectContaining({ authed: true, apiKey: 'FKEY', eulerpoolKey: 'EKEY' })
			);
		} finally {
			env.FMP_API_KEY = undefined;
			env.EULERPOOL_API_KEY = undefined;
		}
	});

	it('sends an old login link on to the login page', async () => {
		expect(await redirected(run('?from=%2Fcompanies', { authed: false, interactive: false }).result)).toEqual({
			status: 303,
			location: '/login?from=%2Fcompanies'
		});
		expect(
			(await redirected(run('?from=https%3A%2F%2Fevil.test', { authed: true, interactive: true }).result)).location
		).toBe('/login');
	});

	it('gives a logged-in browser that lost the bypass cookie its cookie back', async () => {
		const { set, result } = run('', { authed: true, interactive: false });
		await result();
		expect(set).toHaveBeenCalledWith(
			BYPASS_COOKIE,
			't'.repeat(40),
			expect.objectContaining({ path: '/', httpOnly: true })
		);
	});

	it('sets no cookie when anonymous or already interactive', async () => {
		for (const locals of [
			{ authed: false, interactive: false },
			{ authed: true, interactive: true }
		]) {
			const { set, result } = run('', locals);
			await result();
			expect(set).not.toHaveBeenCalled();
		}
	});
});
