import { afterEach, describe, expect, it } from 'vitest';
import { forgetOpened, openedFor, rememberOpened } from './opened';

afterEach(forgetOpened);

describe('the opened PDF', () => {
	const file = new File(['%PDF-1.4'], 'a.pdf', { type: 'application/pdf' });

	it('is given back only for the client it was opened as', () => {
		rememberOpened('12345678', file);
		expect(openedFor('12345678')).toBe(file);
		expect(openedFor('87654321')).toBeNull();
	});

	it('is gone once forgotten, and a new one replaces the old', () => {
		rememberOpened('12345678', file);
		forgetOpened();
		expect(openedFor('12345678')).toBeNull();
		const other = new File(['%PDF-1.4'], 'b.pdf');
		rememberOpened('12345678', file);
		rememberOpened('87654321', other);
		expect(openedFor('12345678')).toBeNull();
		expect(openedFor('87654321')).toBe(other);
	});
});
