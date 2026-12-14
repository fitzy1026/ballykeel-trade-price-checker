import { beforeEach, describe, expect, it } from 'vitest';
import { parseCsv } from '../src/csv.js';
import { confirmVersion, createPendingVersion } from '../src/price-list.js';
import { createGarage, createStaff, get, loginAs, resetDb } from './helpers.js';

const CSV = `part_number,description,list_price,stock
FLT-0310,Oil filter VW 1.6 TDI,9.95,140
WPR-2400,Wiper blade 24 inch,14.20,0
BAT-0075,075 car battery 12V 60Ah,112.00,6
`;

describe('price lookup', () => {
  let bronze: string, gold: string, staffId: number;

  beforeEach(async () => {
    await resetDb();
    const staff = await createStaff();
    staffId = staff.id;
    await createGarage('oak@garage.test', 'Oakfield Garage', 'bronze');
    await createGarage('summit@garage.test', 'Summit Body Shop', 'gold');
    const parsed = parseCsv(CSV);
    if (!parsed.ok) throw new Error(parsed.error);
    await confirmVersion(await createPendingVersion({ accountId: staff.id, fileName: 'a.csv', ...parsed }));
    bronze = await loginAs('oak@garage.test');
    gold = await loginAs('summit@garage.test');
  });

  it('shows each garage its own price for the same part', async () => {
    const bronzePage = await (await get('/search?q=FLT-0310', bronze)).text();
    const goldPage = await (await get('/search?q=FLT-0310', gold)).text();
    expect(bronzePage).toContain('€8.96');   // 9.95 less 10%
    expect(goldPage).toContain('€7.96');     // 9.95 less 20%
    expect(bronzePage).not.toContain('€7.96');
    expect(goldPage).not.toContain('€8.96');
  });

  it('never shows the list price or another garage', async () => {
    const page = await (await get('/search?q=FLT-0310', bronze)).text();
    expect(page).not.toContain('9.95');
    expect(page).toContain('Oakfield Garage');
    expect(page).not.toContain('Summit');
    expect(page).toContain('ex VAT');
  });

  it('shows the first 50 matches and says there are others', async () => {
    const bulbs = Array.from({ length: 60 }, (_, i) => `BLB-${String(i).padStart(3, '0')},Bulb H7,2.00,5\n`).join('');
    const parsed = parseCsv(`part_number,description,list_price,stock\n${bulbs}`);
    if (!parsed.ok) throw new Error(parsed.error);
    await confirmVersion(await createPendingVersion({ accountId: staffId, fileName: 'bulbs.csv', ...parsed }));

    const wide = await (await get('/search?q=BLB', bronze)).text();
    expect(wide).toContain('Showing the first 50 matches. Narrow your search to see others.');
    expect(new Set(wide.match(/BLB-\d{3}/g)).size).toBe(50);
    const narrow = await (await get('/search?q=BLB-01', bronze)).text();
    expect(new Set(narrow.match(/BLB-\d{3}/g)).size).toBe(10);
    expect(narrow).not.toContain('Showing the first');
  });

  it('ignores a level or account sent by the browser', async () => {
    const page = await (
      await get('/search?q=FLT-0310&level=gold&price_level=gold&account=2&accountId=2', bronze)
    ).text();
    expect(page).toContain('€8.96');
    expect(page).not.toContain('€7.96');
  });

  it('shows in stock or out of stock, never the quantity', async () => {
    const inStock = await (await get('/search?q=FLT-0310', bronze)).text();
    expect(inStock).toContain('In stock');
    expect(inStock).not.toContain('140');
    const out = await (await get('/search?q=WPR-2400', bronze)).text();
    expect(out).toContain('Out of stock');
  });

  it('finds by description and says so when nothing matches', async () => {
    expect(await (await get('/search?q=battery', bronze)).text()).toContain('BAT-0075');
    expect(await (await get('/search?q=zzzz', bronze)).text()).toContain('No parts found');
  });

  it('asks for at least 2 characters', async () => {
    const page = await (await get('/search?q=a', bronze)).text();
    expect(page).toContain('at least 2 characters');
    expect(page).not.toContain('BAT-0075');
  });

  it('shows a search term containing HTML as plain text', async () => {
    const page = await (await get('/search?q=' + encodeURIComponent('<script>alert(1)</script>'), bronze)).text();
    expect(page).not.toContain('<script>alert(1)</script>');
  });

  it('sends staff away from the garage page', async () => {
    const staff = await loginAs('staff@ballykeel.test');
    const res = await get('/search', staff);
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/staff/price-list');
  });

  // The live search asks for the results on their own as the garage types.
  describe('live search results', () => {
    it('returns only the results, priced for the logged-in garage', async () => {
      const res = await get('/search/results?q=FLT-0310&level=gold', bronze);
      const part = await res.text();
      expect(res.status).toBe(200);
      expect(part).not.toContain('<html');
      expect(part).toContain('€8.96');
      expect(part).not.toContain('€7.96');
      expect(part).not.toContain('9.95');
      expect(await (await get('/search/results?q=FLT-0310', gold)).text()).toContain('€7.96');
    });

    it('gives the same answers as the full page for short and unmatched searches', async () => {
      expect(await (await get('/search/results?q=a', bronze)).text()).toContain('at least 2 characters');
      expect(await (await get('/search/results?q=zzzz', bronze)).text()).toContain('No parts found');
    });

    it('is closed to visitors who are not logged in, and to staff', async () => {
      const loggedOut = await get('/search/results?q=FLT-0310');
      expect(loggedOut.status).toBe(302);
      expect(loggedOut.headers.get('location')).toBe('/login');
      const staff = await loginAs('staff@ballykeel.test');
      const res = await get('/search/results?q=FLT-0310', staff);
      expect(res.status).toBe(403);
      expect(await res.text()).not.toContain('FLT-0310');
    });

    it('shows a search term containing HTML as plain text', async () => {
      const part = await (await get('/search/results?q=' + encodeURIComponent('<script>alert(1)</script>'), bronze)).text();
      expect(part).not.toContain('<script>alert(1)</script>');
    });

    it('loads the live search script on the lookup page', async () => {
      expect(await (await get('/search', bronze)).text()).toContain('<script src="/assets/search.js" defer');
      const script = await get('/assets/search.js');
      expect(script.status).toBe(200);
      expect(script.headers.get('content-type')).toContain('text/javascript');
    });
  });
});
