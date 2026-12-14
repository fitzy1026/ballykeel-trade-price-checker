import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { searchParts } from '../src/price-list.js';
import { createGarage, createStaff, get, loginAs, post, resetDb, uploadCsv } from './helpers.js';

const SAMPLE = readFileSync('data/sample-parts.csv', 'utf8');
const HEADER = 'part_number,description,list_price,stock\n';

describe('staff price list pages', () => {
  let staff: string;

  beforeEach(async () => {
    await resetDb();
    await createStaff();
    await createGarage('oak@garage.test', 'Oakfield Garage', 'bronze');
    staff = await loginAs('staff@ballykeel.test');
  });

  it('uploads the brief sample, previews it, and goes live only on confirm', async () => {
    const res = await uploadCsv(staff, SAMPLE);
    expect(res.status).toBe(302);
    const previewUrl = res.headers.get('location')!;
    expect(previewUrl).toMatch(/^\/staff\/price-list\/versions\/\d+$/);

    const preview = await (await get(previewUrl, staff)).text();
    expect(preview).toContain('4 new parts');
    expect(preview).toContain('3 rows rejected');
    expect(preview).toContain('EXH-7710');
    expect(preview).toContain('list price is missing');
    expect(preview).toContain('rows 2 and 8');

    expect((await searchParts('FLT')).hasPriceList).toBe(false);
    const confirm = await post(`${previewUrl}/confirm`, staff);
    expect(confirm.status).toBe(302);
    expect((await searchParts('FLT')).parts).toHaveLength(1);
    expect((await searchParts('BRK-1042')).parts).toHaveLength(0);
  });

  it('cancel throws the upload away', async () => {
    const previewUrl = (await uploadCsv(staff, SAMPLE)).headers.get('location')!;
    expect((await post(`${previewUrl}/cancel`, staff)).status).toBe(302);
    expect((await get(previewUrl, staff)).status).toBe(404);
    expect((await searchParts('FLT')).hasPriceList).toBe(false);
  });

  it('refuses the wrong spreadsheet with a clear message and changes nothing', async () => {
    const res = await uploadCsv(staff, 'customer,phone\nOakfield,061 555 0100\n');
    expect(res.status).toBe(400);
    expect(await res.text()).toContain('does not look like a parts file');
    expect((await searchParts('FLT')).hasPriceList).toBe(false);
  });

  it('refuses a request with no file, and a file that is too big', async () => {
    expect((await post('/staff/price-list/upload', staff)).status).toBe(400);
    const big = 'part_number,description,list_price,stock\n' + 'A,B,1.00,1\n'.repeat(100_000);
    expect((await uploadCsv(staff, big)).status).toBe(400);
  });

  it('shows a part description containing HTML as plain text', async () => {
    const previewUrl = (await uploadCsv(
      staff,
      'part_number,description,list_price,stock\nX-1,<script>alert(1)</script>,1.00,1\n',
    )).headers.get('location')!;
    await post(`${previewUrl}/confirm`, staff);
    const garage = await loginAs('oak@garage.test');
    const page = await (await get('/search?q=X-1', garage)).text();
    expect(page).not.toContain('<script>alert(1)</script>');
    expect(page).toContain('&lt;script&gt;');
  });

  it('answers 404 for a version that does not exist and 400 for a bad id', async () => {
    expect((await get('/staff/price-list/versions/9999', staff)).status).toBe(404);
    expect((await post('/staff/price-list/versions/abc/confirm', staff)).status).toBe(400);
  });

  it('lists past uploads on the price list page', async () => {
    const previewUrl = (await uploadCsv(staff, SAMPLE, 'december.csv')).headers.get('location')!;
    await post(`${previewUrl}/confirm`, staff);
    const page = await (await get('/staff/price-list', staff)).text();
    expect(page).toContain('december.csv');
    expect(page).toContain('Live');
  });

  it('shows each price change and will not go live until a flagged price is ticked as checked', async () => {
    await post(`${(await uploadCsv(staff, SAMPLE)).headers.get('location')!}/confirm`, staff);
    // 112.00 keyed as 11.20, and one ordinary increase.
    const previewUrl = (await uploadCsv(
      staff,
      `${HEADER}BAT-0075,075 car battery 12V 60Ah,11.20,4\nFLT-0310,Oil filter VW 1.6 TDI,10.45,140\n`,
    )).headers.get('location')!;

    const preview = await (await get(previewUrl, staff)).text();
    expect(preview).toContain('Check these first');
    expect(preview).toContain('Price down 90%. Possible misplaced decimal point');
    expect(preview).toContain('€112.00');
    expect(preview).toContain('€11.20');
    expect(preview).toContain('+5%');
    expect(preview).toContain('I have checked the flagged prices');

    const refused = await post(`${previewUrl}/confirm`, staff);
    expect(refused.status).toBe(400);
    expect(await refused.text()).toContain('Tick the box');
    expect((await searchParts('BAT-0075')).parts[0]!.listPriceCents).toBe(11200);

    expect((await post(`${previewUrl}/confirm`, staff, { checked: 'yes' })).status).toBe(302);
    expect((await searchParts('BAT-0075')).parts[0]!.listPriceCents).toBe(1120);
  });

  it('an ordinary price update needs no tick', async () => {
    await post(`${(await uploadCsv(staff, SAMPLE)).headers.get('location')!}/confirm`, staff);
    const previewUrl = (await uploadCsv(staff, `${HEADER}FLT-0310,Oil filter VW 1.6 TDI,10.45,140\n`))
      .headers.get('location')!;
    expect(await (await get(previewUrl, staff)).text()).not.toContain('Check these first');
    expect((await post(`${previewUrl}/confirm`, staff)).status).toBe(302);
    expect((await searchParts('FLT-0310')).parts[0]!.listPriceCents).toBe(1045);
  });

  it('hands the rejected rows back as a file that can be fixed and uploaded on its own', async () => {
    const previewUrl = (await uploadCsv(
      staff,
      `${HEADER}A-1,Widget,POA,4\nB-1,=HYPERLINK("http://bad.example"),,2\nC-1,Bolt,1.00,2\n`,
    )).headers.get('location')!;
    await post(`${previewUrl}/confirm`, staff);

    const res = await get(`${previewUrl}/rejected.csv`, staff);
    expect(res.headers.get('content-disposition')).toContain('attachment');
    const file = await res.text();
    expect(file).toContain('problem,part_number,description,list_price,stock');
    expect(file).toContain('"Row 2: list price ""POA"" is not a number (write it like 48.50)","A-1","Widget","POA","4"');
    // A cell that a spreadsheet would run as a formula is handed back as plain text.
    expect(file).toContain(`"'=HYPERLINK(""http://bad.example"")"`);

    // Staff correct the two cells and upload only this file. The problem column is ignored.
    const fixed = file.replace(',"POA",', ',"2.50",').replace(',"","2"', ',"3.00","2"');
    const secondUrl = (await uploadCsv(staff, fixed, 'rejected-rows.csv')).headers.get('location')!;
    const second = await (await get(secondUrl, staff)).text();
    expect(second).toContain('2 new parts');
    expect(second).toContain('0 rows rejected');
    await post(`${secondUrl}/confirm`, staff);
    expect((await searchParts('-1')).parts.map((p) => p.partNumber)).toEqual(['A-1', 'B-1', 'C-1']);

    const garage = await loginAs('oak@garage.test');
    expect((await get(`${previewUrl}/rejected.csv`, garage)).status).not.toBe(200);
  });

  it('a full-list upload shows what comes off the price list before it does', async () => {
    await post(`${(await uploadCsv(staff, SAMPLE)).headers.get('location')!}/confirm`, staff);
    const previewUrl = (await uploadCsv(
      staff, `${HEADER}FLT-0310,Oil filter VW 1.6 TDI,9.95,140\n`, 'full.csv', 'replace',
    )).headers.get('location')!;
    const preview = await (await get(previewUrl, staff)).text();
    expect(preview).toContain('Uploaded as the full list');
    expect(preview).toContain('Coming off the price list (3)');
    expect(preview).toContain('WPR-2400');

    // Taking most of the price list off is not something to do on one click.
    expect(preview).toContain('3 of the 4 parts on the price list come off it (75%)');
    expect((await post(`${previewUrl}/confirm`, staff)).status).toBe(400);
    expect((await searchParts('WPR-2400')).parts).toHaveLength(1);

    expect((await post(`${previewUrl}/confirm`, staff, { checked: 'yes' })).status).toBe(302);
    expect((await searchParts('WPR-2400')).parts).toHaveLength(0);
    expect((await searchParts('FLT-0310')).parts).toHaveLength(1);
  });

  it('will not put last year\'s price list live on one click', async () => {
    const rows = (euros: string) =>
      Array.from({ length: 40 }, (_, i) => `P-${i + 1},Part ${i + 1},${euros},5\n`).join('');
    await post(`${(await uploadCsv(staff, HEADER + rows('100.00'), '2026.csv')).headers.get('location')!}/confirm`, staff);

    // Every price a little lower. No single price is flagged.
    const previewUrl = (await uploadCsv(staff, HEADER + rows('95.00'), '2025.csv')).headers.get('location')!;
    const preview = await (await get(previewUrl, staff)).text();
    expect(preview).not.toContain('Check these first');
    expect(preview).toContain('Stop and check this is the right file');
    expect(preview).toContain('40 of the 40 parts on the price list change price (100%)');
    expect(preview).toContain('40 of the 40 price changes are decreases');
    expect(preview).toContain('40 down, 0 up. Typical change -5%.');

    const refused = await post(`${previewUrl}/confirm`, staff);
    expect(refused.status).toBe(400);
    expect(await refused.text()).toContain('Tick the box to say you have checked this upload');
    expect((await searchParts('P-1')).parts[0]!.listPriceCents).toBe(10000);

    expect((await post(`${previewUrl}/confirm`, staff, { checked: 'yes' })).status).toBe(302);
    expect((await searchParts('P-1')).parts[0]!.listPriceCents).toBe(9500);
  });

  it('handles a 5,000-part price list: warns, lists the first 200 changes, goes live and undoes', async () => {
    // This year 50.00 to 99.99. Last year every price 5% lower.
    const file = (factor: number) => HEADER + Array.from({ length: 5000 }, (_, i) =>
      `P-${String(i).padStart(5, '0')},Part ${i},${(Math.round((5000 + i) * factor) / 100).toFixed(2)},5\n`).join('');
    await post(`${(await uploadCsv(staff, file(1), '2026.csv')).headers.get('location')!}/confirm`, staff);
    expect((await searchParts('P-00000')).parts[0]!.listPriceCents).toBe(5000);

    const previewUrl = (await uploadCsv(staff, file(0.95), '2025.csv')).headers.get('location')!;
    const preview = await (await get(previewUrl, staff)).text();
    expect(preview).toContain('5000 of the 5000 parts on the price list change price (100%)');
    expect(preview).toContain('5000 of the 5000 price changes are decreases');
    expect(preview).toMatch(/5000 down, 0 up\. Typical change -5(\.\d)?%\./);
    expect(preview).toContain('Price changes (5000)');
    expect(preview).toContain('Showing the first 200.');
    expect(new Set(preview.match(/P-\d{5}/g)).size).toBe(200);

    expect((await post(`${previewUrl}/confirm`, staff)).status).toBe(400);
    expect((await post(`${previewUrl}/confirm`, staff, { checked: 'yes' })).status).toBe(302);
    expect((await searchParts('P-00000')).parts[0]!.listPriceCents).toBe(4750);

    expect((await post(`${previewUrl}/undo`, staff)).status).toBe(302);
    expect((await searchParts('P-00000')).parts[0]!.listPriceCents).toBe(5000);
  });

  it('shows who uploaded each file', async () => {
    const previewUrl = (await uploadCsv(staff, SAMPLE, 'december.csv')).headers.get('location')!;
    expect(await (await get(previewUrl, staff)).text()).toContain('by Test Staff');
    await post(`${previewUrl}/confirm`, staff);
    const page = await (await get('/staff/price-list', staff)).text();
    expect(page).toContain('<th>By</th>');
    expect(page).toContain('<td>Test Staff</td>');
  });

  it('says a preview is out of date and takes the confirm button away', async () => {
    const slowUrl = (await uploadCsv(staff, SAMPLE)).headers.get('location')!;
    await post(`${(await uploadCsv(staff, `${HEADER}Z-1,Other,1.00,1\n`)).headers.get('location')!}/confirm`, staff);
    const preview = await (await get(slowUrl, staff)).text();
    expect(preview).toContain('This preview is out of date');
    expect(preview).not.toContain('Make this price list live');
  });

  it('treats a second click on confirm as done, not as an error', async () => {
    const previewUrl = (await uploadCsv(staff, SAMPLE)).headers.get('location')!;
    await post(`${previewUrl}/confirm`, staff);
    const again = await post(`${previewUrl}/confirm`, staff);
    expect(again.status).toBe(302);
    expect(again.headers.get('location')).toContain('done=confirmed');
  });

  it('shows staff the values it read from another format', async () => {
    const previewUrl = (await uploadCsv(staff, `${HEADER}A-1,Widget,€4.20,4\n,,,\nTOTAL,,4.20,4\n`))
      .headers.get('location')!;
    const preview = await (await get(previewUrl, staff)).text();
    expect(preview).toContain('1 value was written in a different format');
    expect(preview).toContain('list price &quot;€4.20&quot; read as 4.20');
    expect(preview).toContain('2 empty or totals rows were skipped');
  });

  it('undo from the price list page puts the previous prices back', async () => {
    const firstUrl = (await uploadCsv(staff, SAMPLE)).headers.get('location')!;
    await post(`${firstUrl}/confirm`, staff);
    const secondUrl = (await uploadCsv(
      staff,
      'part_number,description,list_price,stock\nFLT-0310,Oil filter VW 1.6 TDI,99.00,140\n',
    )).headers.get('location')!;
    await post(`${secondUrl}/confirm`, staff, { checked: 'yes' });
    expect((await searchParts('FLT-0310')).parts[0]!.listPriceCents).toBe(9900);

    expect(await (await get('/staff/price-list', staff)).text()).toContain('Undo this upload');
    expect((await post(`${secondUrl}/undo`, staff)).status).toBe(302);
    expect((await searchParts('FLT-0310')).parts[0]!.listPriceCents).toBe(995);

    // The first version has nothing before it, so it cannot be undone.
    expect((await post(`${firstUrl}/undo`, staff)).status).toBe(400);
  });
});
