// The root layout's cache guard: `admin` and `mayUseClient` reach the page only on an interactive (never cached)
// request, so the cached public copy that anonymous visitors get never shows the Settings link or Use for client.
import { describe, expect, it } from 'vitest';
import { load } from './+layout.server';

const run = (locals: { readonly interactive: boolean; readonly admin: boolean; readonly mayUseClient: boolean }) =>
	load({ locals } as unknown as Parameters<typeof load>[0]);

describe('root layout load', () => {
	it('hides admin and mayUseClient on a request that may be cached', () => {
		expect(run({ interactive: false, admin: true, mayUseClient: true })).toEqual({
			interactive: false,
			admin: false,
			mayUseClient: false
		});
	});

	it('passes admin and mayUseClient on an interactive request', () => {
		expect(run({ interactive: true, admin: true, mayUseClient: true })).toEqual({
			interactive: true,
			admin: true,
			mayUseClient: true
		});
	});

	it('does not grant what the person lacks, even when interactive', () => {
		expect(run({ interactive: true, admin: false, mayUseClient: false })).toMatchObject({
			admin: false,
			mayUseClient: false
		});
	});
});
