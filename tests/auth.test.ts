import { beforeEach, describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from '../src/auth.js';
import { db } from '../src/db/client.js';
import { sessions } from '../src/db/schema.js';
import { createGarage, createStaff, get, loginAs, post, resetDb, TEST_PASSWORD } from './helpers.js';

describe('passwords', () => {
  it('verifies the right password and refuses a wrong one', async () => {
    const hash = await hashPassword('correct horse');
    expect(hash).not.toContain('correct horse');
    expect(await verifyPassword('correct horse', hash)).toBe(true);
    expect(await verifyPassword('wrong', hash)).toBe(false);
  });
  it('gives a different hash each time (salted)', async () => {
    expect(await hashPassword('same')).not.toBe(await hashPassword('same'));
  });
});

describe('login and access', () => {
  beforeEach(async () => {
    await resetDb();
    await createStaff();
    await createGarage('oak@garage.test', 'Oakfield Garage', 'bronze');
  });

  it('sends a visitor with no session to the login page', async () => {
    for (const path of ['/', '/search', '/staff/price-list', '/staff/customers']) {
      const res = await get(path);
      expect(res.status).toBe(302);
      expect(res.headers.get('location')).toBe('/login');
    }
  });

  it('refuses a wrong password and an unknown email with the same message', async () => {
    const wrong = await post('/login', undefined, { email: 'oak@garage.test', password: 'nope' });
    const unknown = await post('/login', undefined, { email: 'nobody@x.test', password: 'nope' });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.headers.get('set-cookie')).toBeNull();
    const pick = async (res: Response) => /class="flash[^>]*>([^<]*)</.exec(await res.text())?.[1];
    const message = await pick(wrong);
    expect(message).toBeTruthy();
    expect(await pick(unknown)).toBe(message);
  });

  it('sets an HttpOnly, SameSite=Lax cookie and stores only a hash of the token', async () => {
    const res = await post('/login', undefined, { email: 'oak@garage.test', password: TEST_PASSWORD });
    const cookie = res.headers.get('set-cookie')!;
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    const token = /session=([^;]+)/.exec(cookie)![1]!;
    const rows = await db.select().from(sessions);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.tokenHash).not.toBe(token);
  });

  it('sends each role to its own home page', async () => {
    const garage = await get('/', await loginAs('oak@garage.test'));
    expect(garage.headers.get('location')).toBe('/search');
    const staff = await get('/', await loginAs('staff@ballykeel.test'));
    expect(staff.headers.get('location')).toBe('/staff/price-list');
  });

  it('refuses a garage on every staff route', async () => {
    const cookie = await loginAs('oak@garage.test');
    expect((await get('/staff/price-list', cookie)).status).toBe(403);
    expect((await get('/staff/customers', cookie)).status).toBe(403);
    expect((await post('/staff/customers/1/level', cookie, { level: 'gold' })).status).toBe(403);
    expect((await post('/staff/price-list/upload', cookie)).status).toBe(403);
    expect((await get('/staff/price-list/versions/1', cookie)).status).toBe(403);
    expect((await get('/staff/price-list/versions/1/rejected.csv', cookie)).status).toBe(403);
    expect((await post('/staff/price-list/versions/1/confirm', cookie)).status).toBe(403);
    expect((await post('/staff/price-list/versions/1/cancel', cookie)).status).toBe(403);
    expect((await post('/staff/price-list/versions/1/undo', cookie)).status).toBe(403);
  });

  it('refuses a visitor with no session on a staff route', async () => {
    const res = await post('/staff/price-list/versions/1/undo', '');
    expect(res.headers.get('location')).toBe('/login');
  });

  it('starts every page with a doctype so browsers lay it out in standards mode', async () => {
    expect(await (await get('/login')).text()).toMatch(/^<!DOCTYPE html><html lang="en">/);
  });

  it('ends the session on logout', async () => {
    const cookie = await loginAs('oak@garage.test');
    await post('/logout', cookie);
    expect((await get('/search', cookie)).headers.get('location')).toBe('/login');
  });

  it('refuses an expired session', async () => {
    const cookie = await loginAs('oak@garage.test');
    await db.update(sessions).set({ expiresAt: new Date(Date.now() - 1000) });
    expect((await get('/search', cookie)).headers.get('location')).toBe('/login');
  });
});
