import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { type AppEnv, currentAccount, endSession, passwordMatches, startSession } from '../auth.js';
import { db } from '../db/client.js';
import { accounts } from '../db/schema.js';
import { type Flash, Layout } from '../views/layout.js';

const loginForm = z.object({
  // No hidden control characters: the database cannot store some of them.
  email: z.string().trim().toLowerCase().min(1).max(254).regex(/^[^\u0000-\u001f\u007f]+$/),
  password: z.string().min(1).max(200),
});

// Guessing passwords: after this many wrong ones for an email, that email is
// locked for a while, even for the right password. Kept in memory, which is
// enough for one server; it starts again from nothing when the server restarts.
const MAX_WRONG_PASSWORDS = 10;
const LOCK_MS = 15 * 60 * 1000;
const MAX_TRACKED_EMAILS = 10_000;
const wrongPasswords = new Map<string, { count: number; since: number }>();

function isLocked(email: string): boolean {
  const entry = wrongPasswords.get(email);
  if (!entry) return false;
  if (Date.now() - entry.since > LOCK_MS) {
    wrongPasswords.delete(email);
    return false;
  }
  return entry.count >= MAX_WRONG_PASSWORDS;
}

function noteWrongPassword(email: string) {
  const entry = wrongPasswords.get(email);
  if (entry) {
    entry.count++;
    return;
  }
  // Full: forget the oldest email, so the list cannot grow without end.
  if (wrongPasswords.size >= MAX_TRACKED_EMAILS) wrongPasswords.delete(wrongPasswords.keys().next().value!);
  wrongPasswords.set(email, { count: 1, since: Date.now() });
}

function LoginPage(props: { flash?: Flash; email?: string }) {
  return (
    <Layout title="Trade login" subtitle="Log in to see your prices and stock." flash={props.flash}>
      <form method="post" action="/login">
        <div class="field">
          <label for="email">Email</label>
          <input
            id="email" name="email" type="email" autocomplete="username" required
            value={props.email} autofocus={!props.email}
          />
        </div>
        <div class="field">
          <label for="password">Password</label>
          <input
            id="password" name="password" type="password" autocomplete="current-password" required
            autofocus={Boolean(props.email)}
          />
        </div>
        <button type="submit">Log in</button>
      </form>
    </Layout>
  );
}

export const loginRoutes = new Hono<AppEnv>();

loginRoutes.get('/login', async (c) =>
  (await currentAccount(c)) ? c.redirect('/') : c.html(<LoginPage />));

loginRoutes.post('/login', async (c) => {
  const form = loginForm.safeParse(await c.req.parseBody());
  const email = form.success ? form.data.email : undefined;
  // One message for every failure, so the page never reveals which emails exist.
  const refuse = () =>
    c.html(<LoginPage email={email} flash={{ kind: 'error', text: 'Email or password is not right.' }} />, 401);
  if (!form.success) return refuse();

  if (isLocked(form.data.email)) {
    const flash: Flash = { kind: 'error', text: 'Too many wrong passwords for this email. Wait 15 minutes and try again.' };
    return c.html(<LoginPage email={email} flash={flash} />, 429);
  }

  const [account] = await db.select().from(accounts).where(eq(accounts.email, form.data.email));
  if (!(await passwordMatches(account, form.data.password)) || !account) {
    noteWrongPassword(form.data.email);
    return refuse();
  }

  wrongPasswords.delete(form.data.email);
  await startSession(c, account.id);
  return c.redirect('/');
});

loginRoutes.post('/logout', async (c) => {
  await endSession(c);
  return c.redirect('/login');
});
