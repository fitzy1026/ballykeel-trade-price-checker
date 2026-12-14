import { parse } from 'csv-parse/sync';

export const MAX_FILE_BYTES = 5_000_000;
export const MAX_DATA_ROWS = 50_000;
// More bad rows than this means the file itself is wrong, not a few cells in it.
export const MAX_REJECTED_ROWS = 1_000;
const COLUMNS = ['part_number', 'description', 'list_price', 'stock'] as const;
type Column = (typeof COLUMNS)[number];

// Other headings a parts spreadsheet commonly uses for the same four columns.
const HEADINGS: Record<Column, string[]> = {
  part_number: ['part_number', 'part_no', 'partnumber', 'part', 'part_code', 'sku', 'item_code', 'code'],
  description: ['description', 'desc', 'part_description', 'item_description'],
  list_price: ['list_price', 'price', 'list', 'list_price_ex_vat', 'price_ex_vat', 'unit_price'],
  stock: ['stock', 'qty', 'quantity', 'stock_qty', 'stock_level', 'qty_in_stock', 'in_stock'],
};
const COLUMN_NAME: Record<Column, string> = {
  part_number: 'part number', description: 'description', list_price: 'list price', stock: 'stock',
};
// How far down the file to look for the headings, in case a title sits above them.
const HEADING_SEARCH_ROWS = 10;
const MAX_KEPT_CELLS = 8;
const MAX_KEPT_CELL_LENGTH = 200;

export type AcceptedRow = {
  partNumber: string;
  description: string;
  listPriceCents: number;
  stock: number;
};
// `cells` is the row as it was in the file, kept so staff can download the
// rejected rows, fix them and upload only those.
export type RejectedRow = { row: number; partNumber: string | null; reason: string; cells?: string[] };
// A value that was not in the plain format but had only one possible meaning,
// so it was read and is shown to staff rather than rejected.
export type TidiedRow = { row: number; partNumber: string; note: string };
export type CsvResult =
  | {
      ok: true;
      accepted: AcceptedRow[];
      rejected: RejectedRow[];
      tidied: TidiedRow[];
      skippedRows: number;
      columnNotes: string[];
    }
  | { ok: false; error: string };

// Reads "48.5" or "48.50" as 4850 cents from the text itself, never through a
// floating-point number. Returns null if the text is not a plain amount.
export function priceToCents(text: string): number | null {
  const match = /^(\d{1,6})(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!match) return null;
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
}

type Read<T> = { value: T; note?: string } | { problem: string };

// Reads a price cell. Formats with one clear meaning are tidied: a euro sign,
// spaces, "1,250.00" and "3,10". Anything that could mean two different
// amounts is refused, because a guess here would put a wrong price live.
export function readPrice(raw: string): Read<number> {
  const text = raw.trim();
  if (text === '') return { problem: 'list price is missing' };
  const shown = `"${text}"`;

  let amount = text.replace(/^(€|eur)/i, '').replace(/(€|eur)$/i, '').replace(/[\s ]/g, '');
  if (/^-[\d.,]+$/.test(amount)) return { problem: `list price ${shown} is negative` };
  if (!/^\d[\d.,]*$/.test(amount)) {
    return { problem: `list price ${shown} is not a number (write it like 48.50)` };
  }

  const comma = amount.lastIndexOf(',');
  const dot = amount.lastIndexOf('.');
  if (comma !== -1 && dot !== -1) {
    // Both marks: the later one is the decimal mark, the other groups thousands.
    const grouped = dot > comma
      ? /^\d{1,3}(,\d{3})+\.\d{1,2}$/.test(amount)
      : /^\d{1,3}(\.\d{3})+,\d{1,2}$/.test(amount);
    if (!grouped) return { problem: `list price ${shown} is not a number (write it like 48.50)` };
    amount = dot > comma ? amount.replaceAll(',', '') : amount.replaceAll('.', '').replace(',', '.');
  } else if (comma !== -1) {
    if (/^\d+,\d{1,2}$/.test(amount)) {
      amount = amount.replace(',', '.');
    } else {
      const whole = amount.replaceAll(',', '');
      return {
        problem: `list price ${shown} is unclear: it could be ${whole}.00 or ${amount.replace(',', '.')}. Write it without the comma`,
      };
    }
  } else if (/^\d+\.\d{3,}$/.test(amount)) {
    return { problem: `list price ${shown} has more than 2 decimal places` };
  }

  const cents = priceToCents(amount);
  if (cents === null) {
    return /^\d{7,}/.test(amount)
      ? { problem: `list price ${shown} is too large` }
      : { problem: `list price ${shown} is not a number (write it like 48.50)` };
  }
  if (cents === 0) return { problem: 'list price must be greater than 0' };
  return amount === text ? { value: cents } : { value: cents, note: `list price ${shown} read as ${amount}` };
}

function readStock(raw: string): Read<number> {
  const text = raw.trim();
  if (text === '') return { problem: 'stock is missing' };
  const shown = `"${text}"`;
  if (/^\d{1,7}$/.test(text)) return { value: Number(text) };
  if (/^-\d/.test(text)) return { problem: `stock ${shown} is negative` };
  // "1,200" and "12.00" are whole numbers written another way.
  const whole = text.replace(/\.0+$/, '').replaceAll(',', '');
  const tidy = /^\d{1,3}(,\d{3})+(\.0+)?$/.test(text) || /^\d+\.0+$/.test(text);
  if (tidy && /^\d{1,7}$/.test(whole)) {
    return { value: Number(whole), note: `stock ${shown} read as ${whole}` };
  }
  return { problem: `stock ${shown} must be a whole number, 0 or more` };
}

function readPartNumber(raw: string): Read<string> {
  const text = raw.trim().toUpperCase();
  if (text === '') return { problem: 'part number is missing' };
  if (text.length > 50) return { problem: 'part number is longer than 50 characters' };
  if (/^\d+(\.\d+)?E\+\d+$/.test(text)) {
    return {
      problem: `part number "${text}" looks like a number the spreadsheet has rewritten. Format that column as text and export again`,
    };
  }
  return { value: text };
}

function readDescription(raw: string): Read<string> {
  const text = raw.trim();
  if (text === '') return { problem: 'description is missing' };
  if (text.length > 200) return { problem: 'description is longer than 200 characters' };
  return { value: text };
}

const cleanHeading = (text: string) =>
  text.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

type HeadingMatch = {
  at: Partial<Record<Column, number>>;
  width: number;
  doubled: string | null;
  notes: string[];
};

function matchHeadings(record: string[]): HeadingMatch {
  const match: HeadingMatch = { at: {}, width: record.length, doubled: null, notes: [] };
  const ignored: string[] = [];
  record.forEach((cell, i) => {
    const heading = cleanHeading(cell);
    const column = COLUMNS.find((name) => HEADINGS[name].includes(heading));
    if (!column) {
      if (heading !== '') ignored.push(cell.trim());
      return;
    }
    const first = match.at[column];
    if (first !== undefined) {
      match.doubled = `Two columns both look like the ${COLUMN_NAME[column]}: "${record[first]!.trim()}" and "${cell.trim()}". Remove or rename one.`;
      return;
    }
    match.at[column] = i;
    if (heading !== column) match.notes.push(`"${cell.trim()}" was used as the ${COLUMN_NAME[column]}`);
  });
  if (ignored.length > 0) {
    match.notes.push(`Columns ignored: ${ignored.slice(0, 10).join(', ')}`);
  }
  return match;
}

const found = (match: HeadingMatch) => COLUMNS.filter((name) => match.at[name] !== undefined);

// Spreadsheets in some countries export with semicolons or tabs between cells.
function findDelimiter(text: string): string {
  const sample = text.split(/\r?\n/, HEADING_SEARCH_ROWS).join('\n');
  const count = (mark: string) => sample.split(mark).length - 1;
  return [',', ';', '\t'].reduce((best, mark) => (count(mark) > count(best) ? mark : best));
}

const keep = (cells: string[]) =>
  cells.slice(0, MAX_KEPT_CELLS).map((cell) => cell.slice(0, MAX_KEPT_CELL_LENGTH));

type Checked =
  | { row: number; partNumber: string; ok: true; value: AcceptedRow; notes: string[]; key: string; cells: string[] }
  | { row: number; partNumber: string; ok: false; reason: string; key: string; cells: string[] };

function listRows(rows: number[]): string {
  if (rows.length === 2) return `rows ${rows[0]} and ${rows[1]}`;
  return `rows ${rows.slice(0, -1).join(', ')} and ${rows.at(-1)}`;
}

// Turns an uploaded file into text. Excel on Windows often saves CSV files in
// an older encoding, where a euro sign would otherwise arrive as a broken character.
export function decodeFile(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

export function parseFile(bytes: Uint8Array): CsvResult {
  if (bytes.length > MAX_FILE_BYTES) return { ok: false, error: 'The file is larger than 5 MB.' };
  const isWorkbook =
    (bytes[0] === 0x50 && bytes[1] === 0x4b) || (bytes[0] === 0xd0 && bytes[1] === 0xcf);
  if (isWorkbook) {
    return {
      ok: false,
      error: 'This is an Excel workbook, not a CSV file. In Excel choose File, Save As, pick "CSV (Comma delimited)", and upload that file.',
    };
  }
  return parseCsv(decodeFile(bytes));
}

export function parseCsv(rawText: string): CsvResult {
  if (Buffer.byteLength(rawText, 'utf8') > MAX_FILE_BYTES) {
    return { ok: false, error: 'The file is larger than 5 MB.' };
  }
  // Hidden control characters (all but tab and the line endings) are dropped.
  // They are never meant, and the database cannot store some of them.
  const text = rawText.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');

  let records: { record: string[]; info: { lines: number } }[];
  try {
    // csv-parse's types do not describe the `info: true` shape, hence the cast.
    records = parse(text, {
      bom: true, skip_empty_lines: true, relax_column_count: true, relax_quotes: true, info: true,
      delimiter: findDelimiter(text),
    }) as unknown as { record: string[]; info: { lines: number } }[];
  } catch (error) {
    const line = (error as { lines?: number }).lines;
    return {
      ok: false,
      error: `The file could not be read as a CSV${line ? ` (the problem is near line ${line})` : ''}. A quote mark that is never closed is the usual cause.`,
    };
  }

  // The headings are normally the first row, but a title row may sit above them.
  const candidates = records.slice(0, HEADING_SEARCH_ROWS).map((item) => matchHeadings(item.record));
  const headerIndex = candidates.findIndex((match) => found(match).length === COLUMNS.length);
  const header = candidates[headerIndex];
  if (!header || header.doubled) {
    const closest = [...candidates].sort((a, b) => found(b).length - found(a).length)[0];
    const missing = COLUMNS.filter((name) => closest?.at[name] === undefined);
    const detail = header?.doubled
      ?? (closest && missing.length < COLUMNS.length
        ? `No column was found for: ${missing.map((name) => COLUMN_NAME[name]).join(', ')}.`
        : '');
    return {
      ok: false,
      error: `This does not look like a parts file. ${detail} The file needs these four headings: ${COLUMNS.join(', ')}.`.replace('  ', ' '),
    };
  }
  const at = header.at as Record<Column, number>;

  const dataRows = records.slice(headerIndex + 1);
  if (dataRows.length > MAX_DATA_ROWS) {
    return { ok: false, error: `The file has more than ${MAX_DATA_ROWS} rows.` };
  }

  const rejected: RejectedRow[] = [];
  const groups = new Map<string, Checked[]>();
  let skippedRows = 0;

  for (const { record, info } of dataRows) {
    const row = info.lines;
    // Spreadsheets often leave empty cells at the end of a row.
    const cells = [...record];
    while (cells.length > header.width && cells.at(-1)!.trim() === '') cells.pop();

    // Empty rows and a totals row at the bottom are not parts.
    const partCell = (cells[at.part_number] ?? '').trim();
    if (cells.every((cell) => cell.trim() === '') || /^(grand |sub)?totals?:?$/i.test(partCell)) {
      skippedRows++;
      continue;
    }

    if (cells.length !== header.width) {
      rejected.push({
        row,
        partNumber: partCell.toUpperCase() || null,
        reason: `row has ${cells.length} columns, expected ${header.width}${
          cells.length > header.width ? '. A description with a comma in it needs quote marks around it' : ''
        }`,
        cells: keep(cells),
      });
      continue;
    }

    const kept = keep(COLUMNS.map((name) => cells[at[name]] ?? ''));
    const partNumber = readPartNumber(cells[at.part_number]!);
    if ('problem' in partNumber) {
      rejected.push({ row, partNumber: null, reason: partNumber.problem, cells: kept });
      continue;
    }
    const description = readDescription(cells[at.description]!);
    const price = readPrice(cells[at.list_price]!);
    const stock = readStock(cells[at.stock]!);

    const fields = [description, price, stock];
    const problems = fields.flatMap((field) => ('problem' in field ? [field.problem] : []));
    const checked: Checked =
      'problem' in description || 'problem' in price || 'problem' in stock
        ? {
            row, partNumber: partNumber.value, ok: false, reason: problems.join('; '),
            key: `invalid:${row}`, cells: kept,
          }
        : {
            row, partNumber: partNumber.value, ok: true,
            value: {
              partNumber: partNumber.value, description: description.value,
              listPriceCents: price.value, stock: stock.value,
            },
            notes: [price.note, stock.note].filter((note) => note !== undefined),
            key: JSON.stringify([description.value, price.value, stock.value]),
            cells: kept,
          };
    const group = groups.get(partNumber.value) ?? [];
    group.push(checked);
    groups.set(partNumber.value, group);
  }

  const accepted: (AcceptedRow & { row: number })[] = [];
  const tidied: TidiedRow[] = [];
  for (const group of groups.values()) {
    const first = group[0]!;
    const allSame = group.every((item) => item.ok && item.key === first.key);
    if (group.length > 1 && !allSame) {
      const rows = group.map((item) => item.row);
      for (const item of group) {
        rejected.push({
          row: item.row,
          partNumber: item.partNumber,
          reason: `part number appears more than once with different details (${listRows(rows)}); keep the right row and remove the other`,
          cells: item.cells,
        });
      }
    } else if (first.ok) {
      accepted.push({ ...first.value, row: first.row });
      for (const note of first.notes) tidied.push({ row: first.row, partNumber: first.partNumber, note });
    } else {
      rejected.push({ row: first.row, partNumber: first.partNumber, reason: first.reason, cells: first.cells });
    }
  }

  rejected.sort((a, b) => a.row - b.row);
  if (accepted.length === 0) {
    const example = rejected[0] ? ` For example, row ${rejected[0].row}: ${rejected[0].reason}.` : '';
    return { ok: false, error: `No valid rows were found in the file, so nothing was changed.${example}` };
  }
  if (rejected.length > MAX_REJECTED_ROWS) {
    const examples = rejected.slice(0, 3).map((item) => `row ${item.row}: ${item.reason}`).join('. ');
    return {
      ok: false,
      error: `${rejected.length} rows in this file have problems, which is too many to review one by one, so nothing was changed. The first few: ${examples}.`,
    };
  }

  accepted.sort((a, b) => a.row - b.row);
  tidied.sort((a, b) => a.row - b.row);
  return {
    ok: true,
    accepted: accepted.map(({ row: _row, ...part }) => part),
    rejected,
    tidied,
    skippedRows,
    columnNotes: header.notes,
  };
}
