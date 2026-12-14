import { readFileSync } from 'node:fs';
import { eq, sql } from 'drizzle-orm';
import { hashPassword } from '../src/auth.js';
import { parseCsv } from '../src/csv.js';
import { db, sqlClient } from '../src/db/client.js';
import { accounts } from '../src/db/schema.js';
import { confirmVersion, createPendingVersion } from '../src/price-list.js';

if (process.env.NODE_ENV === 'production') {
  throw new Error('The seed script wipes the database and must not run in production.');
}

// Test logins for local use only. They are listed in the README.
const LOGINS = [
  { email: 'staff@ballykeel.test', password: 'staff-demo-1', role: 'staff', name: 'Counter Staff', priceLevel: null },
  { email: 'oakfield@garage.test', password: 'bronze-demo-1', role: 'garage', name: 'Oakfield Garage', priceLevel: 'bronze' },
  { email: 'riverside@garage.test', password: 'silver-demo-1', role: 'garage', name: 'Riverside Motors', priceLevel: 'silver' },
  { email: 'summit@garage.test', password: 'gold-demo-1', role: 'garage', name: 'Summit Body Shop', priceLevel: 'gold' },
] as const;

await db.execute(
  sql`truncate table parts, price_list_versions, sessions, accounts restart identity cascade`,
);

for (const { password, ...account } of LOGINS) {
  await db.insert(accounts).values({ ...account, passwordHash: await hashPassword(password) });
}

// The starter price list goes through the same checks and steps as a staff upload.
const parsed = parseCsv(readFileSync('data/starter-parts.csv', 'utf8'));
if (!parsed.ok) throw new Error(`Starter price list refused: ${parsed.error}`);
if (parsed.rejected.length > 0) {
  throw new Error(`Starter price list has ${parsed.rejected.length} bad rows.`);
}
const [staff] = await db.select().from(accounts).where(eq(accounts.role, 'staff'));
const versionId = await createPendingVersion({
  accountId: staff!.id,
  fileName: 'starter-parts.csv',
  accepted: parsed.accepted,
  rejected: parsed.rejected,
});
if ((await confirmVersion(versionId)) !== 'ok') throw new Error('Starter price list did not go live.');
console.log(`Starter price list is live: ${parsed.accepted.length} parts.`);

console.log('Test logins:');
for (const login of LOGINS) {
  console.log(`  ${login.email}  /  ${login.password}  (${login.priceLevel ?? 'staff'})`);
}
await sqlClient.end();
