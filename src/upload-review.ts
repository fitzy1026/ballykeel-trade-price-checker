import type { AcceptedRow } from './csv.js';
import { formatEuro } from './pricing.js';

// Works out what an upload would change, part by part, and which prices a
// person should look at before it goes live. No database in here: it compares
// the list before with the list after.

// A price moving by more than this, up or down, is flagged for a second look.
export const BIG_CHANGE_PERCENT = 30;
// A new part has no old price to compare with, so it is compared with the
// other parts that share the start of its part number (CLT-, FLT- and so on).
const FAMILY_MIN_SIZE = 4;
const FAMILY_FACTOR = 4;

// The checks above look at one price at a time. These look at the upload as a
// whole, because the wrong file (last year's list, say) can be full of prices
// that each look fine. With fewer price changes than this there is no pattern
// to judge, and every change is on screen anyway.
const PATTERN_MIN_CHANGES = 20;
// More than this share of the price list changing price in one upload.
export const WIDE_CHANGE_PERCENT = 25;
// At least this share of the price changes being decreases.
export const MOSTLY_DOWN_PERCENT = 80;
// More than this share of the price list coming off it in one upload.
export const BIG_REMOVAL_PERCENT = 10;

export type PriceChange = { part: AcceptedRow; oldCents: number; percent: number };
export type OtherChange = { before: AcceptedRow; after: AcceptedRow };
export type Flag = {
  partNumber: string;
  description: string;
  oldCents: number | null;
  newCents: number;
  reason: string;
};
export type Review = {
  added: AcceptedRow[];
  priceChanges: PriceChange[];
  otherChanges: OtherChange[];
  removed: AcceptedRow[];
  flags: Flag[];
  // Things about the upload as a whole that a person should stop and read.
  warnings: string[];
  pricesUp: number;
  pricesDown: number;
  // The middle price change, in percent. Null when no price changed.
  typicalPercent: number | null;
  totalBefore: number;
  totalAfter: number;
};

export const formatPercent = (percent: number) => {
  const rounded = Math.abs(percent) >= 10 ? Math.round(percent) : Math.round(percent * 10) / 10;
  return `${rounded > 0 ? '+' : ''}${rounded}%`;
};

// 265.00 typed as 26.50 or 2650.00 is the classic slip.
function looksLikeDecimalSlip(oldCents: number, newCents: number): boolean {
  const ratio = newCents / oldCents;
  return [0.01, 0.1, 10, 100].some((slip) => Math.abs(ratio / slip - 1) < 0.05);
}

const family = (partNumber: string) => {
  const cut = partNumber.indexOf('-');
  return cut > 0 ? partNumber.slice(0, cut) : null;
};

function median(sorted: number[]): number {
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

export function reviewChanges(before: AcceptedRow[], after: AcceptedRow[]): Review {
  const old = new Map(before.map((part) => [part.partNumber, part]));
  const now = new Map(after.map((part) => [part.partNumber, part]));

  const review: Review = {
    added: [], priceChanges: [], otherChanges: [], flags: [], warnings: [],
    pricesUp: 0, pricesDown: 0, typicalPercent: null,
    removed: before.filter((part) => !now.has(part.partNumber)),
    totalBefore: before.length,
    totalAfter: after.length,
  };

  const families = new Map<string, number[]>();
  for (const part of after) {
    const name = family(part.partNumber);
    if (!name) continue;
    const prices = families.get(name) ?? [];
    prices.push(part.listPriceCents);
    families.set(name, prices);
  }

  for (const part of after) {
    const was = old.get(part.partNumber);
    if (!was) {
      review.added.push(part);
      const name = family(part.partNumber);
      const prices = name ? families.get(name)! : [];
      if (name && prices.length > FAMILY_MIN_SIZE) {
        const others = [...prices].sort((a, b) => a - b);
        others.splice(others.indexOf(part.listPriceCents), 1);
        const typical = Math.round(median(others));
        const low = part.listPriceCents * FAMILY_FACTOR < typical;
        const high = part.listPriceCents > typical * FAMILY_FACTOR;
        if (low || high) {
          review.flags.push({
            partNumber: part.partNumber, description: part.description,
            oldCents: null, newCents: part.listPriceCents,
            reason: `New part priced far ${low ? 'below' : 'above'} the other ${name} parts (typically ${formatEuro(typical)})${
              looksLikeDecimalSlip(typical, part.listPriceCents) ? '. Possible misplaced decimal point' : ''
            }`,
          });
        }
      }
    } else if (was.listPriceCents !== part.listPriceCents) {
      const percent = ((part.listPriceCents - was.listPriceCents) / was.listPriceCents) * 100;
      review.priceChanges.push({ part, oldCents: was.listPriceCents, percent });
      if (Math.abs(percent) > BIG_CHANGE_PERCENT) {
        review.flags.push({
          partNumber: part.partNumber, description: part.description,
          oldCents: was.listPriceCents, newCents: part.listPriceCents,
          reason: `Price ${percent > 0 ? 'up' : 'down'} ${formatPercent(Math.abs(percent)).slice(1)}${
            looksLikeDecimalSlip(was.listPriceCents, part.listPriceCents) ? '. Possible misplaced decimal point' : ''
          }`,
        });
      }
    } else if (was.description !== part.description || was.stock !== part.stock) {
      review.otherChanges.push({ before: was, after: part });
    }
  }

  const changed = review.priceChanges.length;
  review.pricesUp = review.priceChanges.filter((change) => change.percent > 0).length;
  review.pricesDown = changed - review.pricesUp;
  if (changed > 0) {
    review.typicalPercent = median(review.priceChanges.map((change) => change.percent).sort((a, b) => a - b));
  }

  const share = (n: number) => Math.round((n / before.length) * 100);
  if (changed >= PATTERN_MIN_CHANGES && changed * 100 > before.length * WIDE_CHANGE_PERCENT) {
    review.warnings.push(
      `${changed} of the ${before.length} parts on the price list change price (${share(changed)}%). Check this is the right file`,
    );
  }
  if (changed >= PATTERN_MIN_CHANGES && review.pricesDown * 100 >= changed * MOSTLY_DOWN_PERCENT) {
    review.warnings.push(
      `${review.pricesDown} of the ${changed} price changes are decreases. Prices mostly going down can mean an older file`,
    );
  }
  if (review.removed.length * 100 > before.length * BIG_REMOVAL_PERCENT) {
    review.warnings.push(
      `${review.removed.length} of the ${before.length} parts on the price list come off it (${share(review.removed.length)}%). If this file is only an update, cancel and upload it as an update`,
    );
  }

  // Biggest movers first, because those are the ones worth reading.
  review.priceChanges.sort((a, b) => Math.abs(b.percent) - Math.abs(a.percent));
  return review;
}
