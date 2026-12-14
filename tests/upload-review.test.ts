import { describe, expect, it } from 'vitest';
import type { AcceptedRow } from '../src/csv.js';
import { reviewChanges } from '../src/upload-review.js';

const part = (partNumber: string, euros: number, stock = 5, description = 'Part'): AcceptedRow => ({
  partNumber, description, listPriceCents: Math.round(euros * 100), stock,
});

describe('reviewing what an upload would change', () => {
  it('sorts every part into new, price change, other change or removed', () => {
    const before = [part('A-1', 10), part('B-1', 20), part('C-1', 30), part('D-1', 40)];
    const after = [part('A-1', 11), part('B-1', 20, 9), part('C-1', 30), part('E-1', 50)];
    const review = reviewChanges(before, after);
    expect(review.priceChanges.map((change) => [change.part.partNumber, change.oldCents, Math.round(change.percent)]))
      .toEqual([['A-1', 1000, 10]]);
    expect(review.otherChanges.map((change) => change.after.partNumber)).toEqual(['B-1']);
    expect(review.added.map((row) => row.partNumber)).toEqual(['E-1']);
    expect(review.removed.map((row) => row.partNumber)).toEqual(['D-1']);
    expect(review.flags).toEqual([]);
    expect([review.totalBefore, review.totalAfter]).toEqual([4, 4]);
  });

  it('lists the biggest price changes first', () => {
    const review = reviewChanges(
      [part('A-1', 100), part('B-1', 100), part('C-1', 100)],
      [part('A-1', 105), part('B-1', 80), part('C-1', 110)],
    );
    expect(review.priceChanges.map((change) => change.part.partNumber)).toEqual(['B-1', 'C-1', 'A-1']);
  });

  it('flags a price that moved more than 30%, but not a normal increase', () => {
    const review = reviewChanges(
      [part('A-1', 100), part('B-1', 100), part('C-1', 100)],
      [part('A-1', 130), part('B-1', 131), part('C-1', 60)],
    );
    expect(review.flags.map((flag) => [flag.partNumber, flag.reason])).toEqual([
      ['B-1', 'Price up 31%'],
      ['C-1', 'Price down 40%'],
    ]);
  });

  it('spots a misplaced decimal point on an existing part', () => {
    const review = reviewChanges([part('CLT-1', 265)], [part('CLT-1', 26.5)]);
    expect(review.flags[0]!.reason).toBe('Price down 90%. Possible misplaced decimal point');
    const up = reviewChanges([part('CLT-1', 26.5)], [part('CLT-1', 2650)]);
    expect(up.flags[0]!.reason).toMatch(/Possible misplaced decimal point/);
  });

  it('flags a new part priced far from the other parts in its family', () => {
    const clutches = [part('CLT-1', 265), part('CLT-2', 310), part('CLT-3', 240), part('CLT-4', 290)];
    const review = reviewChanges(clutches, [...clutches, part('CLT-5', 26.5), part('CLT-6', 280)]);
    expect(review.flags).toHaveLength(1);
    expect(review.flags[0]).toMatchObject({ partNumber: 'CLT-5', oldCents: null, newCents: 2650 });
    expect(review.flags[0]!.reason).toBe('New part priced far below the other CLT parts (typically €280.00)');
  });

  it('does not judge a new part when there are too few like it to compare with', () => {
    const review = reviewChanges([part('CLT-1', 265), part('CLT-2', 310)], [
      part('CLT-1', 265), part('CLT-2', 310), part('CLT-3', 26.5), part('ODD', 1),
    ]);
    expect(review.flags).toEqual([]);
  });
});

// A price list of numbered parts at 100.00 each, and the same list with the
// first few parts priced a percentage above or below that.
const list = (size: number) => Array.from({ length: size }, (_, i) => part(`P-${i + 1}`, 100));
const move = (parts: AcceptedRow[], howMany: number, percent: number) =>
  parts.map((row, i) => (i < howMany ? { ...row, listPriceCents: 10000 + percent * 100 } : row));

describe('looking at the upload as a whole', () => {
  it('counts the prices going up and down and finds the typical change', () => {
    const review = reviewChanges(
      [part('A-1', 100), part('B-1', 100), part('C-1', 100), part('D-1', 100)],
      [part('A-1', 95), part('B-1', 96), part('C-1', 110), part('D-1', 100)],
    );
    expect([review.pricesDown, review.pricesUp, review.typicalPercent]).toEqual([2, 1, -4]);
    expect(reviewChanges([part('A-1', 100)], [part('A-1', 100)]).typicalPercent).toBeNull();
  });

  it('warns when last year\'s prices are uploaded over this year\'s', () => {
    const review = reviewChanges(list(200), move(list(200), 200, -5));
    // No single price moved far enough to be flagged. Only the pattern gives it away.
    expect(review.flags).toEqual([]);
    expect(review.warnings).toEqual([
      '200 of the 200 parts on the price list change price (100%). Check this is the right file',
      '200 of the 200 price changes are decreases. Prices mostly going down can mean an older file',
    ]);
  });

  it('warns when more than a quarter of the price list changes price, even upwards', () => {
    expect(reviewChanges(list(100), move(list(100), 26, 5)).warnings).toEqual([
      '26 of the 100 parts on the price list change price (26%). Check this is the right file',
    ]);
    expect(reviewChanges(list(100), move(list(100), 25, 5)).warnings).toEqual([]);
  });

  it('warns when nearly all the price changes are decreases', () => {
    const after = move(move(list(1000), 20, 5), 16, -5);   // 16 down, 4 up
    expect(reviewChanges(list(1000), after).warnings).toEqual([
      '16 of the 20 price changes are decreases. Prices mostly going down can mean an older file',
    ]);
    const mixed = move(move(list(1000), 20, 5), 15, -5);   // 15 down, 5 up
    expect(reviewChanges(list(1000), mixed).warnings).toEqual([]);
  });

  it('leaves a small update alone, whatever direction it goes', () => {
    expect(reviewChanges(list(30), move(list(30), 19, -5)).warnings).toEqual([]);
  });

  it('warns when more than a tenth of the price list would come off it', () => {
    expect(reviewChanges(list(100), list(89)).warnings).toEqual([
      '11 of the 100 parts on the price list come off it (11%). If this file is only an update, cancel and upload it as an update',
    ]);
    expect(reviewChanges(list(100), list(90)).warnings).toEqual([]);
  });

  it('has nothing to warn about on the very first upload', () => {
    expect(reviewChanges([], list(500)).warnings).toEqual([]);
  });
});
