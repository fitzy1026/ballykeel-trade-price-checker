import type { Context } from 'hono';
import type { AppEnv } from '../auth.js';
import type { Account } from '../db/schema.js';
import { Layout } from './layout.js';

// A proper page for anything that cannot be done, in place of a bare line of text.
export function problem(
  c: Context<AppEnv>, status: 400 | 403 | 404 | 413 | 500, title: string, text: string,
) {
  // Not set when the problem comes up before the login check has run.
  const account = c.get('account') as Account | undefined;
  const body = (
    <>
      <p>{text}</p>
      <a class="btn" href="/">Back to the start</a>
    </>
  );
  return c.html(
    <Layout title={title} account={account}>
      {account ? <div class="card">{body}</div> : body}
    </Layout>,
    status,
  );
}
