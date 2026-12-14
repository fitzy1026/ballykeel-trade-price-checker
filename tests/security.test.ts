import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { app } from '../src/app.js';
import { verifyPassword } from '../src/auth.js';
import { db } from '../src/db/client.js';
import { accounts, sessions } from '../src/db/schema.js';
import { searchParts } from '../src/price-list.js';
import {
  createGarage, createStaff, get, loginAs, OWN_SITE, post, resetDb, TEST_PASSWORD, uploadCsv,
} from './helpers.js';

const HEADER = 'part_number,description,list_price,stock\n';
const NUL = String.fromCharCode(0);

describe('things an attacker or a slip of the hand might try', () => {
  let staff: string, garage: string, garageId: number;

  beforeEach(async () => {
    await resetDb();
    await createStaff();
    garageId = (await createGarage('oak@garage.test', 'Oakfield Garage', 'bronze')).id;
    staff = await loginAs('staff@ballykeel.test');
    garage = await loginAs('oak@garage.test');
  });

  const levelOf = async (id: number) =>
    (await db.select().from(accounts).where(eq(accounts.id, id)))[0]!.priceLevel;

  describe('forms sent from another website', () => {
    it('cannot change a price level, and nothing is changed', async () => {
      const res = await post(`/staff/customers/${garageId}/level`, staff, { level: 'gold' }, 'https://evil.example');
      expect(res.status).toBe(403);
      expect(await levelOf(garageId)).toBe('bronze');
    });

    it('cannot log a garage out', async () => {
      expect((await post('/logout', garage, {}, 'https://evil.example')).status).toBe(403);
      expect((await get('/search', garage)).status).toBe(200);
    });

    it('are refused when they do not say where they came from at all', async () => {
      expect((await post(`/staff/customers/${garageId}/level`, staff, { level: 'gold' }, null)).status).toBe(403);
      expect(await levelOf(garageId)).toBe('bronze');
    });

    it('are refused from a look-alike address', async () => {
      for (const origin of ['http://localhost.evil.example', 'http://evil.example/localhost', 'null']) {
        expect((await post('/logout', garage, {}, origin)).status, origin).toBe(403);
      }
      expect((await get('/search', garage)).status).toBe(200);
    });

    it('the same form from our own page still works', async () => {
      expect((await post(`/staff/customers/${garageId}/level`, staff, { level: 'gold' })).status).toBe(302);
      expect(await levelOf(garageId)).toBe('gold');
    });
  });

  describe('input the database cannot store', () => {
    it('a hidden zero character in the search box gives a normal page, not a crash', async () => {
      expect((await get('/search?q=a%00b', garage)).status).toBe(200);
      expect((await get('/search/results?q=%00%00%00', garage)).status).toBe(200);
    });

    it('a hidden zero character in the login email is a normal wrong login', async () => {
      const res = await post('/login', undefined, { email: `oak${NUL}@garage.test`, password: TEST_PASSWORD });
      expect(res.status).toBe(401);
    });

    it('a hidden zero character in an uploaded file or its name is dropped and the row still loads', async () => {
      const res = await uploadCsv(staff, `${HEADER}NUL-1,Brake${NUL} pad,10.00,3\n`, `parts${NUL}.csv`);
      expect(res.status).toBe(302);
      await post(`${res.headers.get('location')!}/confirm`, staff);
      expect((await searchParts('NUL-1')).parts.map((p) => p.description)).toEqual(['Brake pad']);
    });
  });

  describe('made-up numbers in an address', () => {
    it('a number too big for the database is a 400, not a crash', async () => {
      expect((await get('/staff/price-list/versions/99999999999', staff)).status).toBe(400);
      expect((await post('/staff/price-list/versions/99999999999999999999/confirm', staff)).status).toBe(400);
      expect((await post('/staff/customers/99999999999/level', staff, { level: 'gold' })).status).toBe(400);
    });

    it('only plain whole numbers are accepted', async () => {
      const previewUrl = (await uploadCsv(staff, `${HEADER}A-1,Bolt,1.00,2\n`)).headers.get('location')!;
      expect((await get(previewUrl, staff)).status).toBe(200);
      for (const id of ['1.0', '%201', '1e0', '0x1', '+1', '01', '0', '-1']) {
        expect((await get(`/staff/price-list/versions/${id}`, staff)).status, id).toBe(400);
        expect((await post(`/staff/customers/${id}/level`, staff, { level: 'gold' })).status, id).toBe(400);
      }
      expect(await levelOf(garageId)).toBe('bronze');
    });
  });

  describe('what the browser is told', () => {
    it('not to keep copies of pages, so Back after logging out shows nothing', async () => {
      for (const [path, cookie] of [['/search?q=FLT', garage], ['/staff/price-list', staff], ['/staff/customers', staff], ['/login', undefined]] as const) {
        expect((await get(path, cookie)).headers.get('cache-control'), path).toBe('no-store');
      }
    });

    it('to run only our own script file, and never to show the site inside a frame', async () => {
      const res = await get('/search', garage);
      const policy = res.headers.get('content-security-policy')!;
      expect(policy).toContain("default-src 'none'");
      expect(policy).toContain("script-src 'self'");
      expect(policy).toContain("frame-ancestors 'none'");
      expect(policy).toContain("form-action 'self'");
      expect(policy).not.toContain('unsafe-inline');
      expect(res.headers.get('x-frame-options')).toBe('DENY');
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    });

    it('the one style block in every page is the one the policy allows, or the page would lose its styling', async () => {
      for (const [path, cookie] of [['/login', undefined], ['/search', garage], ['/staff/price-list', staff], ['/staff/nothing-here', staff]] as const) {
        const res = await get(path, cookie);
        const styles = [...(await res.text()).matchAll(/<style>([\s\S]*?)<\/style>/g)];
        expect(styles.length, path).toBe(1);
        const fingerprint = createHash('sha256').update(styles[0]![1]!).digest('base64');
        expect(res.headers.get('content-security-policy'), path).toContain(`style-src 'sha256-${fingerprint}'`);
      }
    });

    it('pages carry no script, event handler or style written into the HTML, which the policy would block', async () => {
      const previewUrl = (await uploadCsv(staff, `${HEADER}A-1,Bolt,1.00,2\nB-1,Nut,POA,1\n`)).headers.get('location')!;
      for (const [path, cookie] of [['/login', undefined], ['/search?q=A-1', garage], ['/staff/price-list', staff], ['/staff/customers', staff], [previewUrl, staff]] as const) {
        const page = await (await get(path, cookie)).text();
        expect(page, path).not.toMatch(/<script(?![^>]*\ssrc="\/assets\/)[^>]*>/);
        expect(page, path).not.toMatch(/<[^>]+\s(on[a-z]+|style)=/);
        expect(page, path).not.toMatch(/javascript:/i);
      }
    });
  });

  describe('logging in', () => {
    it('locks an email after 10 wrong passwords, even for the right one, and leaves other accounts alone', async () => {
      await createGarage('river@garage.test', 'Riverside Motors', 'silver');
      for (let attempt = 1; attempt <= 10; attempt++) {
        const res = await post('/login', undefined, { email: 'river@garage.test', password: `guess-${attempt}` });
        expect(res.status, `attempt ${attempt}`).toBe(401);
      }
      const locked = await post('/login', undefined, { email: 'river@garage.test', password: TEST_PASSWORD });
      expect(locked.status).toBe(429);
      expect(locked.headers.get('set-cookie')).toBeNull();
      // Upper case and spaces are the same email, so they do not get round the lock.
      expect((await post('/login', undefined, { email: ' River@Garage.test ', password: TEST_PASSWORD })).status).toBe(429);
      expect((await post('/login', undefined, { email: 'oak@garage.test', password: TEST_PASSWORD })).status).toBe(302);
    });

    it('a right password clears the count of wrong ones', async () => {
      await createGarage('summit@garage.test', 'Summit Body Shop', 'gold');
      for (let round = 0; round < 3; round++) {
        for (let attempt = 0; attempt < 6; attempt++) {
          expect((await post('/login', undefined, { email: 'summit@garage.test', password: 'wrong' })).status).toBe(401);
        }
        expect((await post('/login', undefined, { email: 'summit@garage.test', password: TEST_PASSWORD })).status).toBe(302);
      }
    });

    it('keeps the email after a wrong password, and never sends the password back', async () => {
      const res = await post('/login', undefined, { email: 'Oak@Garage.test', password: 'not-the-password-xyz' });
      expect(res.status).toBe(401);
      const page = await res.text();
      expect(page).toContain('value="oak@garage.test"');
      expect(page).not.toContain('not-the-password-xyz');
    });

    it('shows an email holding HTML as plain text', async () => {
      const page = await (await post('/login', undefined, { email: '"><script>alert(1)</script>', password: 'x' })).text();
      expect(page).not.toContain('<script>alert(1)</script>');
    });

    it('sends someone already logged in straight to their own page', async () => {
      const res = await get('/login', garage);
      expect(res.status).toBe(302);
      expect(res.headers.get('location')).toBe('/');
    });

    it('refuses a form far bigger than any login, without reading it', async () => {
      const res = await post('/login', undefined, { email: 'oak@garage.test', password: 'x'.repeat(200_000) });
      expect(res.status).toBe(413);
    });

    it('clears out sessions that have run out', async () => {
      const [oak] = await db.select().from(accounts).where(eq(accounts.email, 'oak@garage.test'));
      await db.insert(sessions).values({ tokenHash: 'old', accountId: oak!.id, expiresAt: new Date(Date.now() - 1000) });
      await loginAs('oak@garage.test');
      expect(await db.select().from(sessions).where(eq(sessions.tokenHash, 'old'))).toEqual([]);
      // The sessions still in date are untouched.
      expect((await get('/search', garage)).status).toBe(200);
    });

    it('a stored password that is damaged never matches and never crashes', async () => {
      for (const stored of ['', 'scrypt', 'scrypt::', 'scrypt:00:', 'scrypt:zz:zz', 'plain:abc:def', 'scrypt:00:abcd']) {
        expect(await verifyPassword(TEST_PASSWORD, stored), stored).toBe(false);
      }
    });
  });

  describe('pages for things that cannot be done', () => {
    it('an address that does not exist gets a proper 404 page with a way back', async () => {
      const res = await get('/staff/nothing-here', staff);
      expect(res.status).toBe(404);
      const page = await res.text();
      expect(page).toMatch(/^<!DOCTYPE html>/);
      expect(page).toContain('Page not found');
      expect(page).toContain('href="/"');
    });

    it('an address that does not exist tells a stranger nothing: they are sent to the login page', async () => {
      const res = await get('/staff/nothing-here');
      expect(res.status).toBe(302);
      expect(res.headers.get('location')).toBe('/login');
    });

    it('a garage on a staff address gets a proper page, still refused', async () => {
      const res = await get('/staff/customers', garage);
      expect(res.status).toBe(403);
      const page = await res.text();
      expect(page).toMatch(/^<!DOCTYPE html>/);
      expect(page).not.toContain('Change level');
    });

    it('the browser asking for a site icon is answered quietly', async () => {
      expect((await app.request('/favicon.ico')).status).toBe(204);
    });
  });

  it('a rejected cell that a spreadsheet would run as a sum is handed back as text, a plain minus number is not', async () => {
    const previewUrl = (await uploadCsv(
      staff, `${HEADER}A-1,Widget,-2+3,4\nB-1,Bolt,-5,2\nC-1,Nut,"-1+cmd|' /C calc'!A0",2\nD-1,Pin,1.00,1\n`,
    )).headers.get('location')!;
    const file = await (await get(`${previewUrl}/rejected.csv`, staff)).text();
    expect(file).toContain(`"A-1","Widget","'-2+3","4"`);
    expect(file).toContain(`"B-1","Bolt","-5","2"`);
    expect(file).toContain(`"'-1+cmd|' /C calc'!A0"`);
  });

  it('a form from our own site is accepted whatever port or name the site runs under', async () => {
    const res = await app.request('http://trade.ballykeel.example:8443/login', {
      method: 'POST',
      headers: { origin: 'https://trade.ballykeel.example:8443' },
      body: new URLSearchParams({ email: 'oak@garage.test', password: TEST_PASSWORD }),
    });
    expect(res.status).toBe(302);
    expect(OWN_SITE).toBe('http://localhost');
  });
});
