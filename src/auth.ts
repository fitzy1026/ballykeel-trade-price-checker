import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { and, eq, gt, lt } from 'drizzle-orm';
import type { Context, MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { db } from './db/client.js';
import { type Account, accounts, sessions } from './db/schema.js';
import { problem } from './views/problem.js';

const scrypt = promisify(scryptCallback) as (password: string, salt: Buffer, keylen: number) => Promise<Buffer>;
const SESSION_COOKIE = 'session';
const SESSION_HOURS = 8;

export type AppEnv = { Variables: { account: Account } };

// Stored as "scrypt:<salt>:<hash>". The password itself is never stored.
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, 64);
  return `scrypt:${salt.toString('hex')}:${hash.toString('hex')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, saltHex, hashHex] = stored.split(':');
  if (scheme !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  if (expected.length === 0) return false;
  const actual = await scrypt(password, Buffer.from(saltHex, 'hex'), expected.length);
  return timingSafeEqual(actual, expected);
}

// Checked when the email is not on file, so a login for an unknown email takes
// as long as one for a real account and the timing gives nothing away.
const noAccountHash = hashPassword(randomBytes(16).toString('hex'));

// True only for a real account with the right password.
export async function passwordMatches(account: Account | undefined, password: string): Promise<boolean> {
  const matches = await verifyPassword(password, account?.passwordHash ?? (await noAccountHash));
  return account !== undefined && matches;
}

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export async function startSession(c: Context, accountId: number) {
  const token = randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + SESSION_HOURS * 60 * 60 * 1000);
  // Sessions that have run out are cleared here, so the table does not grow for ever.
  await db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
  await db.insert(sessions).values({ tokenHash: hashToken(token), accountId, expiresAt });
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'Lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    expires: expiresAt,
  });
}

export async function endSession(c: Context) {
  const token = getCookie(c, SESSION_COOKIE);
  if (token) await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
  deleteCookie(c, SESSION_COOKIE, { path: '/' });
}

// The account is looked up in the database on every request, so a level change
// by staff applies on the garage's very next page.
export async function currentAccount(c: Context): Promise<Account | null> {
  const token = getCookie(c, SESSION_COOKIE);
  if (!token) return null;
  const [row] = await db
    .select({ account: accounts })
    .from(sessions)
    .innerJoin(accounts, eq(accounts.id, sessions.accountId))
    .where(and(eq(sessions.tokenHash, hashToken(token)), gt(sessions.expiresAt, new Date())));
  return row?.account ?? null;
}

export const requireLogin: MiddlewareHandler<AppEnv> = async (c, next) => {
  const account = await currentAccount(c);
  if (!account) return c.redirect('/login');
  c.set('account', account);
  await next();
};

export const requireStaff: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.get('account').role !== 'staff') {
    return problem(c, 403, 'Staff only', 'This page is for Ballykeel staff.');
  }
  await next();
};
