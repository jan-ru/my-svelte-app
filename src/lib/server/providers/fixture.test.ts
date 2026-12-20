import { describe, expect, it } from 'vitest';
import { scrub } from './fixture';

describe('scrub', () => {
	it('keeps the structure and removes the data', () => {
		const value = {
			name: 'Apple Inc.',
			price: 187.44,
			website: null,
			listed: true,
			date: '2024-09-28',
			links: [
				{ symbol: 'TSM', name: 'Taiwan Semiconductor' },
				{ symbol: 'ASML', name: 'ASML' },
				{ symbol: 'X', name: 'Third' }
			]
		};
		expect(scrub(value)).toEqual({
			name: 'x',
			price: 1,
			website: null,
			listed: true,
			date: '2000-01-01',
			links: [
				{ symbol: 'x', name: 'x' },
				{ symbol: 'x', name: 'x' }
			]
		});
	});
	it('keeps the field names of a statement: its lines, and the keys of its values', () => {
		const statement = {
			lines: ['revenue', 'netIncome', 'eps'],
			years: [
				{
					fiscalYear: '2025',
					date: '2025-09-27',
					currency: 'USD',
					values: { revenue: 391035000000, netIncome: null, eps: 6.11 }
				},
				{ fiscalYear: '2024', date: '2024-09-28', currency: 'USD', values: { revenue: 1, netIncome: 2, eps: 3 } },
				{ fiscalYear: '2023', date: '2023-09-30', currency: 'USD', values: { revenue: 1, netIncome: 2, eps: 3 } }
			]
		};
		const out = scrub(statement) as {
			lines: string[];
			years: { fiscalYear: string; values: Record<string, number | null> }[];
		};
		expect(out.lines).toEqual(['revenue', 'netIncome', 'eps']);
		expect(out.years).toHaveLength(2);
		expect(out.years[0]?.fiscalYear).toBe('x');
		expect(out.years[0]?.values).toEqual({ revenue: 1, netIncome: null, eps: 1 });
	});
});
