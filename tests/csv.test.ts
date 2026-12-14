import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseCsv, priceToCents } from '../src/csv.js';

const HEADER = 'part_number,description,list_price,stock\n';
const parseOk = (text: string) => {
  const result = parseCsv(text);
  if (!result.ok) throw new Error(`expected ok, got: ${result.error}`);
  return result;
};

describe('priceToCents', () => {
  it('reads whole euros', () => expect(priceToCents('112')).toBe(11200));
  it('reads one decimal', () => expect(priceToCents('48.5')).toBe(4850));
  it('reads two decimals', () => expect(priceToCents('9.95')).toBe(995));
  it('refuses three decimals', () => expect(priceToCents('9.955')).toBeNull());
  it('refuses text, signs and symbols', () => {
    for (const bad of ['', 'abc', '-5', '€5', '1,50', '1e3']) expect(priceToCents(bad)).toBeNull();
  });
  it('refuses amounts over 999,999.99', () => expect(priceToCents('1000000')).toBeNull());
});

describe('parseCsv with the brief sample', () => {
  const result = parseOk(readFileSync('data/sample-parts.csv', 'utf8'));

  it('accepts the four clean parts', () => {
    expect(result.accepted.map((r) => r.partNumber)).toEqual([
      'FLT-0310', 'BAT-0075', 'WPR-2400', 'CLT-5531',
    ]);
    expect(result.accepted[0]).toEqual({
      partNumber: 'FLT-0310', description: 'Oil filter VW 1.6 TDI', listPriceCents: 995, stock: 140,
    });
  });

  it('rejects the missing price and both conflicting duplicates', () => {
    expect(result.rejected.map((r) => [r.row, r.partNumber])).toEqual([
      [2, 'BRK-1042'], [7, 'EXH-7710'], [8, 'BRK-1042'],
    ]);
    expect(result.rejected[0]!.reason).toMatch(/more than once.*rows 2 and 8/);
    expect(result.rejected[1]!.reason).toMatch(/list price is missing/);
  });
});

describe('parseCsv file checks', () => {
  it('refuses wrong headings', () => {
    const result = parseCsv('sku,name,price,qty\nA,B,1,1\n');
    expect(result.ok).toBe(false);
  });
  it('refuses an empty file', () => expect(parseCsv('').ok).toBe(false));
  it('refuses a file with no valid rows', () => {
    expect(parseCsv(HEADER + 'A1,Thing,,5\n').ok).toBe(false);
  });
  it('accepts headings in another order, another case, with a byte-order mark', () => {
    const result = parseOk('﻿Stock,List_Price,Description,Part_Number\n5,1.00,Thing,a1\n');
    expect(result.accepted).toEqual([
      { partNumber: 'A1', description: 'Thing', listPriceCents: 100, stock: 5 },
    ]);
  });
});

describe('parseCsv row checks', () => {
  const good = 'OK-1,Good part,1.00,1\n';
  const rejectedReason = (row: string) => parseOk(HEADER + good + row).rejected[0]?.reason;

  it('rejects a missing part number', () => expect(rejectedReason(',Thing,1.00,1\n')).toMatch(/part number/));
  it('rejects a missing description', () => expect(rejectedReason('A1,,1.00,1\n')).toMatch(/description/));
  it('rejects a zero price', () => expect(rejectedReason('A1,Thing,0,1\n')).toMatch(/greater than 0/));
  it('rejects a negative stock', () => expect(rejectedReason('A1,Thing,1.00,-1\n')).toMatch(/stock/));
  it('rejects a fractional stock', () => expect(rejectedReason('A1,Thing,1.00,1.5\n')).toMatch(/stock/));
  it('rejects a row with too few columns', () => expect(rejectedReason('A1,Thing\n')).toBeDefined());
  it('ignores blank lines and keeps spreadsheet row numbers', () => {
    const result = parseOk(HEADER + good + '\n' + 'A1,Thing,bad,1\n');
    expect(result.rejected[0]!.row).toBe(4);
  });
  it('counts identical duplicates once, comparing normalised values', () => {
    const result = parseOk(HEADER + 'a1,Thing,48.5,2\nA1, Thing ,48.50,2\n');
    expect(result.accepted).toHaveLength(1);
    expect(result.rejected).toHaveLength(0);
  });
  it('rejects every row of a duplicate when one of them is invalid', () => {
    const result = parseOk(HEADER + good + 'A1,Thing,1.00,1\nA1,Thing,,1\n');
    expect(result.rejected.map((r) => r.row)).toEqual([3, 4]);
  });
  it('keeps a comma inside a quoted description', () => {
    const result = parseOk(HEADER + 'A1,"Pads, front",1.00,1\n');
    expect(result.accepted[0]!.description).toBe('Pads, front');
  });
});
