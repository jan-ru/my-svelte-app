import { describe, expect, it } from 'vitest';
import { SourceError } from '../source-error';
import { checkModel, outcomeOfError, outcomeOfValue } from './contract';

const statement = {
	lines: ['revenue'],
	years: [{ fiscalYear: '2025', date: '2025-09-27', currency: 'USD', values: { revenue: 1 } }]
};

describe('outcomeOfValue', () => {
	it('accepts a value in the model shape', () => {
		expect(outcomeOfValue('statement', statement)).toBe('ok');
		expect(outcomeOfValue('prices', [{ date: '2026-01-02', close: 1, volume: null }])).toBe('ok');
		expect(outcomeOfValue('profile', null)).toBe('ok');
		expect(outcomeOfValue('news', [])).toBe('ok');
	});
	it('calls a value in another shape drift', () => {
		expect(outcomeOfValue('statement', { lines: 'revenue', years: [] })).toBe('drift');
		expect(outcomeOfValue('prices', [{ date: '2026-01-02', close: '1' }])).toBe('drift');
	});
	it('calls an empty statement or price list drift, since a well-known company has rows', () => {
		expect(outcomeOfValue('statement', { lines: [], years: [] })).toBe('drift');
		expect(outcomeOfValue('ratios', { lines: [], years: [] })).toBe('drift');
		expect(outcomeOfValue('prices', [])).toBe('drift');
	});
});

describe('outcomeOfError', () => {
	it('sorts each kind of SourceError', () => {
		expect(outcomeOfError(new SourceError('config', 'FMP rejected the API key'))).toBe('credentials');
		expect(outcomeOfError(new SourceError('plan', 'Not available on this FMP plan'))).toBe('unavailable');
		expect(outcomeOfError(new SourceError('limit', 'FMP rate limit reached'))).toBe('unavailable');
		expect(outcomeOfError(new SourceError('unavailable', 'FMP returned 503'))).toBe('unavailable');
		expect(outcomeOfError(new SourceError('unavailable', 'FMP could not be reached', 'TimeoutError'))).toBe(
			'unavailable'
		);
	});
	it("calls a parser's own unexpected-response error drift", () => {
		expect(outcomeOfError(new SourceError('unavailable', 'Unexpected response from FMP'))).toBe('drift');
		expect(outcomeOfError(new SourceError('unavailable', 'Unexpected response from Yahoo Finance'))).toBe('drift');
	});
	it('calls anything that is not a SourceError drift', () => {
		expect(outcomeOfError(new TypeError('x is not a function'))).toBe('drift');
	});
});

describe('checkModel', () => {
	it('returns the outcome of a value or of a thrown error and never throws', async () => {
		expect(await checkModel('statement', async () => statement)).toBe('ok');
		expect(await checkModel('statement', async () => ({}))).toBe('drift');
		expect(await checkModel('news', () => Promise.reject(new SourceError('limit', 'rate limit')))).toBe('unavailable');
		expect(await checkModel('news', () => Promise.reject(new Error('boom')))).toBe('drift');
	});
});
