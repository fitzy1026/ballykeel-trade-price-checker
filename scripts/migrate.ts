import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { db, sqlClient } from '../src/db/client.js';

await migrate(db, { migrationsFolder: './drizzle' });
await sqlClient.end();
console.log('Database is up to date.');
