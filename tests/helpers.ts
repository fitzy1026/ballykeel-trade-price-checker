import { sql } from 'drizzle-orm';
import { app } from '../src/app.js';
import { hashPassword } from '../src/auth.js';
import { db } from '../src/db/client.js';
import { accounts } from '../src/db/schema.js';
import type { PriceLevel } from '../src/pricing.js';

export const TEST_PASSWORD = 'test-password-1';
// What a browser sends with a form posted from one of our own pages.
export const OWN_SITE = 'http://localhost';

export async function resetDb() {
  await db.execute(
    sql`truncate table parts, price_list_versions, sessions, accounts restart identity cascade`,
  );
}

export async function createStaff(email = 'staff@ballykeel.test') {
  const [row] = await db.insert(accounts).values({
    email, passwordHash: await hashPassword(TEST_PASSWORD), role: 'staff', name: 'Test Staff',
  }).returning();
  return row!;
}

export async function createGarage(email: string, name: string, priceLevel: PriceLevel) {
  const [row] = await db.insert(accounts).values({
    email, passwordHash: await hashPassword(TEST_PASSWORD), role: 'garage', name, priceLevel,
  }).returning();
  return row!;
}

// Logs in through the real login page and returns the cookie to send on later requests.
export async function loginAs(email: string, password = TEST_PASSWORD): Promise<string> {
  const res = await app.request('/login', {
    method: 'POST',
    headers: { origin: OWN_SITE },
    body: new URLSearchParams({ email, password }),
  });
  const cookie = res.headers.get('set-cookie');
  if (res.status !== 302 || !cookie) throw new Error(`login failed for ${email}: ${res.status}`);
  return cookie.split(';')[0]!;
}

export function get(path: string, cookie?: string) {
  return app.request(path, { headers: cookie ? { cookie } : {} });
}

// Pass a different origin (or null for none) to act as a form on another website.
export function post(
  path: string, cookie: string | undefined, form: Record<string, string> = {}, origin: string | null = OWN_SITE,
) {
  return app.request(path, {
    method: 'POST',
    headers: { ...(cookie ? { cookie } : {}), ...(origin ? { origin } : {}) },
    body: new URLSearchParams(form),
  });
}

export function uploadCsv(
  cookie: string, text: string, fileName = 'parts.csv', mode: 'merge' | 'replace' = 'merge',
) {
  const form = new FormData();
  form.append('file', new File([text], fileName, { type: 'text/csv' }));
  form.append('mode', mode);
  return app.request('/staff/price-list/upload', {
    method: 'POST', headers: { cookie, origin: OWN_SITE }, body: form,
  });
}
