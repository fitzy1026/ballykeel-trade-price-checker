import { describe, expect, it } from 'vitest';
import { formatEuro, netPriceCents } from '../src/pricing.js';

describe('netPriceCents', () => {
  it('takes 10% off for bronze', () => expect(netPriceCents(10000, 'bronze')).toBe(9000));
  it('takes 15% off for silver', () => expect(netPriceCents(10000, 'silver')).toBe(8500));
  it('takes 20% off for gold', () => expect(netPriceCents(10000, 'gold')).toBe(8000));
  it('rounds half a cent up', () => expect(netPriceCents(995, 'bronze')).toBe(896));
  it('rounds below half a cent down', () => expect(netPriceCents(1420, 'silver')).toBe(1207));
  it('gives whole cents for the brief sample', () => {
    expect(netPriceCents(4850, 'gold')).toBe(3880);
    expect(netPriceCents(26500, 'silver')).toBe(22525);
  });
});

describe('formatEuro', () => {
  it('shows two decimals', () => expect(formatEuro(896)).toBe('€8.96'));
  it('pads cents', () => expect(formatEuro(11200)).toBe('€112.00'));
  it('pads single cents', () => expect(formatEuro(905)).toBe('€9.05'));
});
