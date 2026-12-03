import { describe, expect, it } from 'vitest';
import { companyHeading, identityOf } from './company-heading';

describe('companyHeading', () => {
	const ibm = { name: 'International Business Machines Corporation', exchangeShort: 'NYSE' };
	it('gives the name with the exchange and ticker', () => {
		expect(companyHeading('IBM', identityOf(ibm))).toBe('International Business Machines Corporation (NYSE:IBM)');
		expect(companyHeading('ABN.AS', identityOf({ name: 'ABN AMRO Bank N.V.', exchangeShort: 'Amsterdam' }))).toBe(
			'ABN AMRO Bank N.V. (Amsterdam:ABN.AS)'
		);
	});
	it('leaves the exchange out when the source has none', () => {
		expect(companyHeading('SAP.DE', identityOf({ name: 'SAP SE', exchangeShort: null }))).toBe('SAP SE (SAP.DE)');
		expect(companyHeading('SAP.DE', identityOf({ name: 'SAP SE', exchangeShort: '  ' }))).toBe('SAP SE (SAP.DE)');
	});
	it('falls back to the ticker without a profile or a name', () => {
		expect(companyHeading('IBM', identityOf(null))).toBe('IBM');
		expect(companyHeading('IBM', identityOf({ name: ' ', exchangeShort: 'NYSE' }))).toBe('IBM');
		expect(companyHeading('IBM', identityOf({ name: null, exchangeShort: 'NYSE' }))).toBe('IBM');
	});
	it('gives the name alone for a private company', () => {
		expect(companyHeading('', { name: 'Café Ölmann BV', exchange: null })).toBe('Café Ölmann BV');
	});
});
