import { describe, expect, it } from 'vitest';
import { parseCsv, parseFile, readPrice } from '../src/csv.js';

const HEADER = 'part_number,description,list_price,stock\n';
const bytes = (text: string) => new TextEncoder().encode(text);

function accepted(text: string) {
  const result = parseCsv(text);
  if (!result.ok) throw new Error(result.error);
  return result;
}

describe('reading prices the way spreadsheets write them', () => {
  it('reads formats that can only mean one amount', () => {
    const cents = (text: string) => {
      const read = readPrice(text);
      return 'value' in read ? read.value : read.problem;
    };
    expect(cents('48.50')).toBe(4850);
    expect(cents('€4.20')).toBe(420);
    expect(cents('4.20 €')).toBe(420);
    expect(cents('EUR 4.20')).toBe(420);
    expect(cents('3,10')).toBe(310);
    expect(cents('1,250.00')).toBe(125000);
    expect(cents('1.250,00')).toBe(125000);
    expect(cents('1 250.00')).toBe(125000);
    expect(cents('14')).toBe(1400);
  });

  it('says what it tidied, and says nothing when the price was already plain', () => {
    expect(readPrice('48.50')).toEqual({ value: 4850 });
    expect(readPrice('€4.20')).toEqual({ value: 420, note: 'list price "€4.20" read as 4.20' });
  });

  it('refuses a price that could mean two amounts instead of guessing', () => {
    const read = readPrice('1,250');
    expect('problem' in read && read.problem).toMatch(/unclear.*1250\.00 or 1\.250/);
  });

  it('gives each kind of bad price its own reason', () => {
    const problem = (text: string) => {
      const read = readPrice(text);
      return 'problem' in read ? read.problem : 'accepted';
    };
    expect(problem('')).toBe('list price is missing');
    expect(problem('POA')).toMatch(/"POA" is not a number/);
    expect(problem('-28.00')).toMatch(/negative/);
    expect(problem('11.155')).toMatch(/more than 2 decimal places/);
    expect(problem('0.00')).toMatch(/greater than 0/);
    expect(problem('12345678.00')).toMatch(/too large/);
    expect(problem('1,2,3')).not.toBe('accepted');
    expect(problem('1e3')).not.toBe('accepted');
  });
});

describe('reading files the way spreadsheets export them', () => {
  it('accepts tidied prices and stock and lists each one for staff to see', () => {
    const result = accepted(`${HEADER}CLN-1,Brake cleaner,€4.20,"1,200"\nBLB-1,Bulb,"3,10",12.0\nFLT-1,Filter,9.95,5\n`);
    expect(result.accepted.map((row) => [row.partNumber, row.listPriceCents, row.stock])).toEqual([
      ['CLN-1', 420, 1200], ['BLB-1', 310, 12], ['FLT-1', 995, 5],
    ]);
    expect(result.tidied.map((row) => [row.row, row.partNumber])).toEqual([
      [2, 'CLN-1'], [2, 'CLN-1'], [3, 'BLB-1'], [3, 'BLB-1'],
    ]);
    expect(result.rejected).toEqual([]);
  });

  it('understands common other headings and ignores extra columns', () => {
    const result = accepted('SKU,Desc,Supplier,Unit Price,Qty\nA-1,Widget,Acme,2.50,4\n');
    expect(result.accepted).toEqual([{ partNumber: 'A-1', description: 'Widget', listPriceCents: 250, stock: 4 }]);
    expect(result.columnNotes.join(' ')).toMatch(/"SKU" was used as the part number/);
    expect(result.columnNotes.join(' ')).toMatch(/Columns ignored: Supplier/);
  });

  it('names the column it could not find', () => {
    const result = parseCsv('part_number,description,stock\nA-1,Widget,4\n');
    expect(result.ok).toBe(false);
    expect(!result.ok && result.error).toMatch(/does not look like a parts file.*No column was found for: list price/);
  });

  it('refuses a file where two columns could both be the price', () => {
    const result = parseCsv('part_number,description,price,list_price,stock\nA-1,Widget,2.00,2.50,4\n');
    expect(!result.ok && result.error).toMatch(/Two columns both look like the list price/);
  });

  it('finds the headings under a title row and skips blank and totals rows', () => {
    const result = accepted(`Ballykeel price file December,,,\n,,,\n${HEADER}A-1,Widget,2.50,4\n,,,\nTOTAL,,2.50,4\n`);
    expect(result.accepted).toHaveLength(1);
    expect(result.rejected).toEqual([]);
    expect(result.skippedRows).toBe(2);
  });

  it('reads semicolon files with decimal commas, as European Excel exports them', () => {
    const result = accepted('part_number;description;list_price;stock\nA-1;Widget, large;2,50;4\n');
    expect(result.accepted).toEqual([
      { partNumber: 'A-1', description: 'Widget, large', listPriceCents: 250, stock: 4 },
    ]);
  });

  it('reads a file saved by Excel in the older Windows encoding', () => {
    // 0x80 is the euro sign and 0xe9 is e-acute in Windows-1252; neither is valid UTF-8.
    const file = new Uint8Array([...bytes(`${HEADER}A-1,Caf`), 0xe9, ...bytes(' filter,'), 0x80, ...bytes('4.20,3\n')]);
    const result = parseFile(file);
    expect(result.ok && result.accepted).toEqual([
      { partNumber: 'A-1', description: 'Café filter', listPriceCents: 420, stock: 3 },
    ]);
  });

  it('tells staff to save an Excel workbook as CSV', () => {
    const result = parseFile(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]));
    expect(!result.ok && result.error).toMatch(/Excel workbook.*Save As/);
  });

  it('rejects a part number the spreadsheet turned into a rounded number', () => {
    const result = accepted(`${HEADER}1.23457E+11,Widget,2.50,4\nA-1,Widget,2.50,4\n`);
    expect(result.rejected[0]!.reason).toMatch(/Format that column as text/);
  });

  it('keeps the original cells of a rejected row so it can be handed back', () => {
    const result = accepted(`${HEADER}A-1,Widget,POA,4\nB-1,Bolt,1.00,2\n`);
    expect(result.rejected).toEqual([
      { row: 2, partNumber: 'A-1', reason: 'list price "POA" is not a number (write it like 48.50)', cells: ['A-1', 'Widget', 'POA', '4'] },
    ]);
  });

  it('reports every problem on a row, not only the first', () => {
    const result = accepted(`${HEADER}A-1,,POA,-3\nB-1,Bolt,1.00,2\n`);
    expect(result.rejected[0]!.reason).toBe(
      'description is missing; list price "POA" is not a number (write it like 48.50); stock "-3" is negative',
    );
  });

  it('refuses the whole file when a huge number of rows are bad, and shows the first problems', () => {
    const bad = Array.from({ length: 1001 }, (_, i) => `BAD-${i},Widget,POA,1\n`).join('');
    const result = parseCsv(`${HEADER}A-1,Widget,1.00,1\n${bad}`);
    expect(!result.ok && result.error).toMatch(/1001 rows in this file have problems.*row 3: list price "POA"/);
  });

  it('refuses a file with more than 50,000 rows', () => {
    const rows = (count: number) =>
      HEADER + Array.from({ length: count }, (_, i) => `P-${i},Widget,1.00,1\n`).join('');
    const tooMany = parseCsv(rows(50_001));
    expect(!tooMany.ok && tooMany.error).toBe('The file has more than 50000 rows.');
    expect(accepted(rows(50_000)).accepted).toHaveLength(50_000);
  });

  it('says where an unreadable file breaks', () => {
    const result = parseCsv(`${HEADER}A-1,"Widget,1.00,1\nB-1,Bolt,1.00,2\n`);
    expect(!result.ok && result.error).toMatch(/could not be read as a CSV/);
  });
});
