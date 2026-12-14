import { and, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../auth.js';
import { db } from '../db/client.js';
import { accounts } from '../db/schema.js';
import { DISCOUNT_PERCENT, PRICE_LEVELS } from '../pricing.js';
import { capitalise, Layout } from '../views/layout.js';
import { problem } from '../views/problem.js';
import { idFrom } from './id.js';

const levelForm = z.object({ level: z.enum(PRICE_LEVELS) });

export const staffCustomersRoutes = new Hono<AppEnv>();

staffCustomersRoutes.get('/staff/customers', async (c) => {
  const garages = await db.select().from(accounts)
    .where(eq(accounts.role, 'garage')).orderBy(accounts.name);
  const flash = c.req.query('saved') === '1'
    ? ({ kind: 'ok', text: 'Price level updated.' } as const)
    : undefined;

  return c.html(
    <Layout
      title="Customers"
      subtitle="Set the price level for each trade customer. A change applies on the garage's next search."
      nav="customers"
      account={c.get('account')}
      flash={flash}
    >
      <div class="card flush">
        <div class="card-head">
          <h2>{garages.length} {garages.length === 1 ? 'garage' : 'garages'}</h2>
          <span class="muted small">
            {PRICE_LEVELS.map((level) => `${capitalise(level)} ${DISCOUNT_PERCENT[level]}%`).join(' · ')} off list
          </span>
        </div>
        <div class="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Garage</th>
                <th>Current level</th>
                <th>Change level</th>
              </tr>
            </thead>
            <tbody>
              {garages.map((garage) => (
                <tr>
                  <td>
                    <strong>{garage.name}</strong>
                    <span class="sub">{garage.email}</span>
                  </td>
                  <td>
                    {garage.priceLevel && (
                      <span class={`pill ${garage.priceLevel}`}>{capitalise(garage.priceLevel)}</span>
                    )}
                  </td>
                  <td>
                    <form method="post" action={`/staff/customers/${garage.id}/level`} class="row">
                      <select name="level" aria-label={`Price level for ${garage.name}`}>
                        {PRICE_LEVELS.map((level) => (
                          <option value={level} selected={level === garage.priceLevel}>
                            {capitalise(level)} ({DISCOUNT_PERCENT[level]}% off)
                          </option>
                        ))}
                      </select>
                      <button type="submit" class="secondary small">Save</button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Layout>,
  );
});

staffCustomersRoutes.post('/staff/customers/:id/level', async (c) => {
  const id = idFrom(c.req.param('id'));
  const form = levelForm.safeParse(await c.req.parseBody());
  if (id === null || !form.success) {
    return problem(c, 400, 'Level not changed', 'That is not a valid price level change.');
  }

  // The role check is part of the update itself, so a staff account can never be given a level.
  const updated = await db.update(accounts)
    .set({ priceLevel: form.data.level })
    .where(and(eq(accounts.id, id), eq(accounts.role, 'garage')))
    .returning({ id: accounts.id });
  if (updated.length === 0) return problem(c, 400, 'Level not changed', 'That garage does not exist.');

  return c.redirect('/staff/customers?saved=1');
});
