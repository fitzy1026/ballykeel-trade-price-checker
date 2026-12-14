import { beforeEach, describe, expect, it } from 'vitest';
import { parseCsv } from '../src/csv.js';
import { confirmVersion, createPendingVersion } from '../src/price-list.js';
import { createGarage, createStaff, get, loginAs, post, resetDb } from './helpers.js';

describe('staff customers page', () => {
  let staffCookie: string, staffId: number, garageId: number;

  beforeEach(async () => {
    await resetDb();
    const staff = await createStaff();
    staffId = staff.id;
    garageId = (await createGarage('oak@garage.test', 'Oakfield Garage', 'bronze')).id;
    const parsed = parseCsv('part_number,description,list_price,stock\nFLT-0310,Oil filter,9.95,140\n');
    if (!parsed.ok) throw new Error(parsed.error);
    await confirmVersion(await createPendingVersion({ accountId: staff.id, fileName: 'a.csv', ...parsed }));
    staffCookie = await loginAs('staff@ballykeel.test');
  });

  it('lists garages with their level, and not staff', async () => {
    const page = await (await get('/staff/customers', staffCookie)).text();
    expect(page).toContain('Oakfield Garage');
    expect(page).not.toContain('Test Staff</td>');
  });

  it('a level change shows in the garage\'s very next search, without logging in again', async () => {
    const garage = await loginAs('oak@garage.test');
    expect(await (await get('/search?q=FLT', garage)).text()).toContain('€8.96');

    const res = await post(`/staff/customers/${garageId}/level`, staffCookie, { level: 'gold' });
    expect(res.status).toBe(302);

    expect(await (await get('/search?q=FLT', garage)).text()).toContain('€7.96');
  });

  it('refuses a level that does not exist, a staff account, and an unknown account', async () => {
    expect((await post(`/staff/customers/${garageId}/level`, staffCookie, { level: 'platinum' })).status).toBe(400);
    expect((await post(`/staff/customers/${staffId}/level`, staffCookie, { level: 'gold' })).status).toBe(400);
    expect((await post('/staff/customers/9999/level', staffCookie, { level: 'gold' })).status).toBe(400);
  });

  it('a garage cannot change its own level', async () => {
    const garage = await loginAs('oak@garage.test');
    expect((await post(`/staff/customers/${garageId}/level`, garage, { level: 'gold' })).status).toBe(403);
    expect(await (await get('/search?q=FLT', garage)).text()).toContain('€8.96');
  });
});
