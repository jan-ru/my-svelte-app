import { describe, expect, it } from 'vitest';
import { withoutComments } from './rendered';

describe('withoutComments', () => {
	it("removes Svelte's hydration comments and keeps the text", () => {
		expect(withoutComments('<p><!--[-->168 companies<!--]--> in 9<!----></p>')).toBe('<p>168 companies in 9</p>');
	});

	it('leaves no comment that removing another one would form', () => {
		expect(withoutComments('<!<!---->--x-->a')).toBe('a');
	});
});
