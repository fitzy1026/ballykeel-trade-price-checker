import { beforeEach, describe, expect, it } from 'vitest';
import { parseCsv } from '../src/csv.js';
import type { UploadMode } from '../src/db/schema.js';
import {
  cancelVersion, confirmVersion, createPendingVersion, getVersion, reviewVersion, searchParts, undoVersion,
} from '../src/price-list.js';
import { createStaff, resetDb } from './helpers.js';

const HEADER = 'part_number,description,list_price,stock\n';
let staffId: number;

async function upload(body: string, mode: UploadMode = 'merge') {
  const parsed = parseCsv(HEADER + body);
  if (!parsed.ok) throw new Error(parsed.error);
  return createPendingVersion({ accountId: staffId, fileName: 'test.csv', mode, ...parsed });
}
async function uploadAndConfirm(body: string, mode: UploadMode = 'merge') {
  const id = await upload(body, mode);
  expect(await confirmVersion(id)).toBe('ok');
  return id;
}

describe('price list versions', () => {
  beforeEach(async () => {
    await resetDb();
    staffId = (await createStaff()).id;
  });

  it('has nothing to search before the first upload', async () => {
    expect(await searchParts('brake')).toEqual({ hasPriceList: false, parts: [] });
  });

  it('keeps a pending version invisible until it is confirmed', async () => {
    const id = await upload('BRK-1,Brake pads,10.00,5\n');
    expect((await searchParts('BRK')).parts).toHaveLength(0);
    expect(await confirmVersion(id)).toBe('ok');
    expect((await searchParts('BRK')).parts).toEqual([
      { partNumber: 'BRK-1', description: 'Brake pads', listPriceCents: 1000, stock: 5 },
    ]);
  });

  it('updates and adds, and keeps parts that are not in the file', async () => {
    await uploadAndConfirm('BRK-1,Brake pads,10.00,5\nFLT-1,Oil filter,5.00,9\n');
    await uploadAndConfirm('BRK-1,Brake pads,12.00,5\nBAT-1,Battery,90.00,2\n');
    const found = (await searchParts('-1')).parts;
    expect(found.map((p) => [p.partNumber, p.listPriceCents])).toEqual([
      ['BAT-1', 9000], ['BRK-1', 1200], ['FLT-1', 500],
    ]);
  });

  it('records what the upload would change', async () => {
    await uploadAndConfirm('A-1,Alpha,1.00,1\nB-1,Bravo,2.00,1\nC-1,Charlie,3.00,1\n');
    const id = await upload('A-1,Alpha,1.50,1\nB-1,Bravo,2.00,7\nC-1,Charlie,3.00,1\nD-1,Delta,4.00,1\nE-1,Echo,,1\n');
    const version = await getVersion(id);
    expect(version!.summary).toMatchObject({ added: 1, priceChanged: 1, otherChanged: 1, unchanged: 1 });
    expect(version!.summary.rejected).toHaveLength(1);
    expect(version!.status).toBe('pending');
  });

  it('marks the old version replaced and remembers what the new one was based on', async () => {
    const first = await uploadAndConfirm('A-1,Alpha,1.00,1\n');
    const second = await uploadAndConfirm('A-1,Alpha,2.00,1\n');
    expect((await getVersion(first))!.status).toBe('replaced');
    expect((await getVersion(second))!.status).toBe('live');
    expect((await getVersion(second))!.basedOnVersionId).toBe(first);
  });

  it('refuses to confirm a version that is out of date', async () => {
    await uploadAndConfirm('A-1,Alpha,1.00,1\n');
    const slow = await upload('A-1,Alpha,2.00,1\n');
    await uploadAndConfirm('A-1,Alpha,3.00,1\n');
    expect(await confirmVersion(slow)).toBe('stale');
    expect((await searchParts('A-1')).parts[0]!.listPriceCents).toBe(300);
  });

  it('refuses to confirm twice, or to confirm something that is not there', async () => {
    const id = await uploadAndConfirm('A-1,Alpha,1.00,1\n');
    expect(await confirmVersion(id)).toBe('not_pending');
    expect(await confirmVersion(9999)).toBe('not_pending');
  });

  it('cancel deletes a pending version only', async () => {
    const live = await uploadAndConfirm('A-1,Alpha,1.00,1\n');
    const pending = await upload('A-1,Alpha,2.00,1\n');
    expect(await cancelVersion(pending)).toBe(true);
    expect(await getVersion(pending)).toBeUndefined();
    expect(await cancelVersion(live)).toBe(false);
    expect((await getVersion(live))!.status).toBe('live');
  });

  it('searches part number and description, any case, and treats % and _ as plain text', async () => {
    await uploadAndConfirm('BRK-1,Front brake pads,10.00,5\nFLT-1,Oil filter 100%,5.00,0\n');
    expect((await searchParts('brk')).parts).toHaveLength(1);
    expect((await searchParts('BRAKE')).parts).toHaveLength(1);
    expect((await searchParts('%')).parts.map((p) => p.partNumber)).toEqual(['FLT-1']);
    expect((await searchParts('_')).parts).toHaveLength(0);
  });

  it('undo puts the previous prices back and marks the bad version undone', async () => {
    const first = await uploadAndConfirm('A-1,Alpha,1.00,1\nB-1,Bravo,2.00,1\n');
    const wrong = await uploadAndConfirm('A-1,Alpha,999.00,1\nZ-9,Wrong part,5.00,1\n');
    expect(await undoVersion(wrong)).toBe(true);
    expect((await searchParts('A-1')).parts[0]!.listPriceCents).toBe(100);
    expect((await searchParts('Z-9')).parts).toHaveLength(0);
    expect((await getVersion(wrong))!.status).toBe('undone');
    expect((await getVersion(first))!.status).toBe('live');
  });

  it('undo works one step at a time, and not on the very first version', async () => {
    const first = await uploadAndConfirm('A-1,Alpha,1.00,1\n');
    const second = await uploadAndConfirm('A-1,Alpha,2.00,1\n');
    const third = await uploadAndConfirm('A-1,Alpha,3.00,1\n');
    expect(await undoVersion(second)).toBe(false);   // not the live one
    expect(await undoVersion(third)).toBe(true);
    expect(await undoVersion(second)).toBe(true);
    expect(await undoVersion(first)).toBe(false);    // nothing before it
    expect((await searchParts('A-1')).parts[0]!.listPriceCents).toBe(100);
  });

  it('a full-list upload takes off the parts that are not in the file', async () => {
    await uploadAndConfirm('A-1,Alpha,1.00,1\nB-1,Bravo,2.00,1\nC-1,Charlie,3.00,1\n');
    const id = await upload('A-1,Alpha,1.50,1\nD-1,Delta,4.00,1\n', 'replace');
    expect((await getVersion(id))!.summary).toMatchObject({ added: 1, priceChanged: 1, removed: 2, mode: 'replace' });
    expect((await searchParts('-1')).parts).toHaveLength(3);   // still pending

    expect(await confirmVersion(id)).toBe('ok');
    expect((await searchParts('-1')).parts.map((p) => [p.partNumber, p.listPriceCents])).toEqual([
      ['A-1', 150], ['D-1', 400],
    ]);
    expect(await undoVersion(id)).toBe(true);
    expect((await searchParts('-1')).parts).toHaveLength(3);
  });

  it('a full-list upload keeps the current price of a part whose row was rejected', async () => {
    await uploadAndConfirm('A-1,Alpha,1.00,1\nB-1,Bravo,2.00,1\nC-1,Charlie,3.00,1\n');
    // B-1 has a typing slip in the file. It must not vanish from the price list because of it.
    const id = await uploadAndConfirm('A-1,Alpha,1.00,1\nB-1,Bravo,POA,1\nNEW-1,Never listed,,1\n', 'replace');
    expect((await getVersion(id))!.summary).toMatchObject({ removed: 1, unchanged: 1 });
    expect((await searchParts('-1')).parts.map((p) => [p.partNumber, p.listPriceCents])).toEqual([
      ['A-1', 100], ['B-1', 200],
    ]);
  });

  it('works out the part by part review from the stored versions', async () => {
    await uploadAndConfirm('A-1,Alpha,10.00,1\nB-1,Bravo,2.00,1\n');
    const id = await upload('A-1,Alpha,1.00,1\nC-1,Charlie,3.00,1\n');
    const review = await reviewVersion((await getVersion(id))!);
    expect(review.priceChanges.map((change) => [change.part.partNumber, change.oldCents])).toEqual([['A-1', 1000]]);
    expect(review.added.map((row) => row.partNumber)).toEqual(['C-1']);
    expect(review.flags.map((flag) => flag.reason)).toEqual(['Price down 90%. Possible misplaced decimal point']);
    expect(review.stale).toBe(false);

    await uploadAndConfirm('B-1,Bravo,2.50,1\n');
    expect((await reviewVersion((await getVersion(id))!)).stale).toBe(true);
  });

  it('a new upload after an undo builds on the restored version', async () => {
    await uploadAndConfirm('A-1,Alpha,1.00,1\n');
    await undoVersion(await uploadAndConfirm('A-1,Alpha,999.00,1\n'));
    await uploadAndConfirm('B-1,Bravo,2.00,1\n');
    expect((await searchParts('A-1')).parts[0]!.listPriceCents).toBe(100);
    expect((await searchParts('B-1')).parts).toHaveLength(1);
  });
});
