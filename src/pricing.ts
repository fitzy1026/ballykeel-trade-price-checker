export const PRICE_LEVELS = ['bronze', 'silver', 'gold'] as const;
export type PriceLevel = (typeof PRICE_LEVELS)[number];

// Percent off list price for each level. Change discounts here only.
export const DISCOUNT_PERCENT: Record<PriceLevel, number> = {
  bronze: 10,
  silver: 15,
  gold: 20,
};

// Whole-cent maths only. Adding 50 before dividing by 100 rounds half a cent up.
export function netPriceCents(listPriceCents: number, level: PriceLevel): number {
  const percentPaid = 100 - DISCOUNT_PERCENT[level];
  return Math.floor((listPriceCents * percentPaid + 50) / 100);
}

export function formatEuro(cents: number): string {
  const euros = Math.floor(cents / 100);
  const rest = String(cents % 100).padStart(2, '0');
  return `€${euros}.${rest}`;
}
