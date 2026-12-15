import { describe, expect, it } from 'vitest';
import { SourceError, failureDetail, failureKind, sourceFailureMessage } from './source-error';

describe('failureKind', () => {
	it("is a SourceError's kind and 'error' for anything else", () => {
		expect(failureKind(new SourceError('limit', 'x'))).toBe('limit');
		expect(failureKind(new Error('boom'))).toBe('error');
		expect(failureKind('text')).toBe('error');
	});
});

describe('failureDetail', () => {
	it('is ", <detail>" for a SourceError that has one, and empty otherwise', () => {
		expect(failureDetail(new SourceError('unavailable', 'x', 'FetchError 403'))).toBe('FetchError 403');
		expect(failureDetail(new SourceError('unavailable', 'x'))).toBeUndefined();
		expect(failureDetail(new Error('boom'))).toBeUndefined();
	});
});

describe('sourceFailureMessage', () => {
	it.each([
		[new SourceError('config', 'x'), 'The FMP key was not accepted. Check FMP_API_KEY.'],
		[new SourceError('plan', 'Premium endpoint'), 'FMP does not provide this for AAPL on your plan.'],
		[new SourceError('limit', 'x'), 'FMP rate limit reached. Try again in a minute.'],
		[new SourceError('unavailable', 'x'), 'FMP is unavailable right now for AAPL. Try again shortly.']
	])('says what went wrong for %s', (error, message) => {
		expect(sourceFailureMessage(error, 'AAPL', 'FMP')).toBe(message);
	});
	it('names the key of the source that rejected it', () => {
		const error = new SourceError('config', 'x');
		expect(sourceFailureMessage(error, 'AAPL', 'Eulerpool', 'EULERPOOL_API_KEY')).toBe(
			'The Eulerpool key was not accepted. Check EULERPOOL_API_KEY.'
		);
	});
	it('never shows the message of a plan failure (#264)', () => {
		const message = sourceFailureMessage(new SourceError('plan', 'Upgrade at fmp.test'), 'AAPL', 'FMP');
		expect(message).toBe('FMP does not provide this for AAPL on your plan.');
		expect(message).not.toContain('fmp.test');
	});
	it('never shows the text of an error that is not a SourceError', () => {
		const message = sourceFailureMessage(new Error('https://example.com/?apikey=secret'), 'AAPL', 'FMP');
		expect(message).toBe('FMP is unavailable right now for AAPL. Try again shortly.');
		expect(message).not.toContain('secret');
	});
});
