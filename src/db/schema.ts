import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn, check, integer, jsonb, pgEnum, pgTable, primaryKey, serial, text,
  timestamp, uniqueIndex,
} from 'drizzle-orm/pg-core';
import type { RejectedRow, TidiedRow } from '../csv.js';

export const roleEnum = pgEnum('role', ['staff', 'garage']);
export const priceLevelEnum = pgEnum('price_level', ['bronze', 'silver', 'gold']);
export const versionStatusEnum = pgEnum('version_status', ['pending', 'live', 'replaced', 'undone']);

export const accounts = pgTable('accounts', {
  id: serial('id').primaryKey(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  role: roleEnum('role').notNull(),
  name: text('name').notNull(),
  priceLevel: priceLevelEnum('price_level'),
}, (t) => [
  // A garage must have a level; staff must not.
  check('garage_has_level', sql`(${t.role} = 'garage') = (${t.priceLevel} is not null)`),
]);

export const sessions = pgTable('sessions', {
  tokenHash: text('token_hash').primaryKey(),
  accountId: integer('account_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
});

// 'merge': the file adds to and updates the list. 'replace': the file is the
// whole list, so parts that are not in it come off.
export type UploadMode = 'merge' | 'replace';

export type VersionSummary = {
  added: number;
  priceChanged: number;
  otherChanged: number;
  unchanged: number;
  rejected: RejectedRow[];
  // Added later, so uploads made before then do not have them.
  mode?: UploadMode;
  removed?: number;
  tidied?: TidiedRow[];
  skippedRows?: number;
  columnNotes?: string[];
};

export const priceListVersions = pgTable('price_list_versions', {
  id: serial('id').primaryKey(),
  status: versionStatusEnum('status').notNull(),
  basedOnVersionId: integer('based_on_version_id').references((): AnyPgColumn => priceListVersions.id),
  uploadedBy: integer('uploaded_by').notNull().references(() => accounts.id),
  fileName: text('file_name').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  summary: jsonb('summary').$type<VersionSummary>().notNull(),
}, (t) => [
  // The database itself refuses a second live version.
  uniqueIndex('one_live_version').on(t.status).where(sql`${t.status} = 'live'`),
]);

export const parts = pgTable('parts', {
  versionId: integer('version_id').notNull().references(() => priceListVersions.id, { onDelete: 'cascade' }),
  partNumber: text('part_number').notNull(),
  description: text('description').notNull(),
  listPriceCents: integer('list_price_cents').notNull(),
  stock: integer('stock').notNull(),
}, (t) => [
  primaryKey({ columns: [t.versionId, t.partNumber] }),
  check('price_positive', sql`${t.listPriceCents} > 0`),
  check('stock_not_negative', sql`${t.stock} >= 0`),
]);

export type Account = typeof accounts.$inferSelect;
export type PriceListVersion = typeof priceListVersions.$inferSelect;
