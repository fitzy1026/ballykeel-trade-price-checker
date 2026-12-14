import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../src/db/client.js';
import { accounts, priceListVersions } from '../src/db/schema.js';
import { resetDb } from './helpers.js';

const emptySummary = { added: 0, priceChanged: 0, otherChanged: 0, unchanged: 0, rejected: [] };

describe('database rules', () => {
  beforeEach(resetDb);

  it('refuses a garage without a price level', async () => {
    await expect(
      db.insert(accounts).values({ email: 'a@x.test', passwordHash: 'x', role: 'garage', name: 'A' }),
    ).rejects.toThrow();
  });

  it('refuses a second live version', async () => {
    const [staff] = await db.insert(accounts)
      .values({ email: 's@x.test', passwordHash: 'x', role: 'staff', name: 'S' }).returning();
    const version = { status: 'live' as const, uploadedBy: staff!.id, fileName: 'a.csv', summary: emptySummary };
    await db.insert(priceListVersions).values(version);
    await expect(db.insert(priceListVersions).values(version)).rejects.toThrow();
  });
});
