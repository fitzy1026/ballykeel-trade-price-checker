import { and, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import type { AcceptedRow, RejectedRow, TidiedRow } from './csv.js';
import { db } from './db/client.js';
import {
  accounts, parts, type PriceListVersion, priceListVersions, type UploadMode, type VersionSummary,
} from './db/schema.js';
import { reviewChanges } from './upload-review.js';

const BATCH_SIZE = 1000;
export const MAX_RESULTS = 50;

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function findLive(tx: Tx) {
  const [live] = await tx.select().from(priceListVersions)
    .where(eq(priceListVersions.status, 'live')).for('update');
  return live;
}

// Builds a complete new price list as a pending version. Garages cannot see it yet.
// 'merge' (the default) starts from a copy of the live list and applies the
// file's valid rows on top. 'replace' keeps only what is in the file, except
// that a part whose row was rejected keeps its live price instead of vanishing
// because of a typing slip.
export async function createPendingVersion(input: {
  accountId: number;
  fileName: string;
  accepted: AcceptedRow[];
  rejected: RejectedRow[];
  mode?: UploadMode;
  tidied?: TidiedRow[];
  skippedRows?: number;
  columnNotes?: string[];
}): Promise<number> {
  const mode = input.mode ?? 'merge';
  return db.transaction(async (tx) => {
    const live = await findLive(tx);

    const before = new Map<string, AcceptedRow>();
    if (live) {
      const rows = await tx.select().from(parts).where(eq(parts.versionId, live.id));
      for (const row of rows) before.set(row.partNumber, row);
    }

    const summary: VersionSummary = {
      added: 0, priceChanged: 0, otherChanged: 0, unchanged: 0, rejected: input.rejected,
      mode, removed: 0, tidied: input.tidied ?? [], skippedRows: input.skippedRows ?? 0,
      columnNotes: input.columnNotes ?? [],
    };
    for (const row of input.accepted) {
      const old = before.get(row.partNumber);
      if (!old) summary.added++;
      else if (old.listPriceCents !== row.listPriceCents) summary.priceChanged++;
      else if (old.description !== row.description || old.stock !== row.stock) summary.otherChanged++;
      else summary.unchanged++;
    }
    const rejectedNumbers = [...new Set(input.rejected.flatMap((row) => row.partNumber ?? []))];
    if (mode === 'replace') {
      const staying = new Set([...input.accepted.map((row) => row.partNumber), ...rejectedNumbers]);
      summary.removed = [...before.keys()].filter((partNumber) => !staying.has(partNumber)).length;
    }

    const [version] = await tx.insert(priceListVersions).values({
      status: 'pending',
      basedOnVersionId: live?.id ?? null,
      uploadedBy: input.accountId,
      fileName: input.fileName,
      summary,
    }).returning({ id: priceListVersions.id });
    const versionId = version!.id;

    if (live && mode === 'merge') {
      // Copy the live list inside the database, without pulling it through the app.
      await tx.execute(sql`
        insert into parts (version_id, part_number, description, list_price_cents, stock)
        select ${versionId}, part_number, description, list_price_cents, stock
        from parts where version_id = ${live.id}
      `);
    }

    for (let i = 0; i < input.accepted.length; i += BATCH_SIZE) {
      const batch = input.accepted.slice(i, i + BATCH_SIZE).map((row) => ({ versionId, ...row }));
      await tx.insert(parts).values(batch).onConflictDoUpdate({
        target: [parts.versionId, parts.partNumber],
        set: {
          description: sql`excluded.description`,
          listPriceCents: sql`excluded.list_price_cents`,
          stock: sql`excluded.stock`,
        },
      });
    }

    if (live && mode === 'replace') {
      for (let i = 0; i < rejectedNumbers.length; i += BATCH_SIZE) {
        const kept = await tx.select().from(parts).where(and(
          eq(parts.versionId, live.id),
          inArray(parts.partNumber, rejectedNumbers.slice(i, i + BATCH_SIZE)),
        ));
        if (kept.length > 0) {
          await tx.insert(parts).values(kept.map((row) => ({ ...row, versionId })))
            .onConflictDoNothing();
        }
      }
    }
    return versionId;
  });
}

// Makes a pending version live, all or nothing. 'stale' means another version
// went live (or was undone) after this file was uploaded, so the preview staff
// saw is no longer true.
export async function confirmVersion(id: number): Promise<'ok' | 'not_pending' | 'stale'> {
  return db.transaction(async (tx) => {
    const [version] = await tx.select().from(priceListVersions)
      .where(eq(priceListVersions.id, id)).for('update');
    if (!version || version.status !== 'pending') return 'not_pending';

    const live = await findLive(tx);
    if ((live?.id ?? null) !== version.basedOnVersionId) return 'stale';

    if (live) {
      await tx.update(priceListVersions).set({ status: 'replaced' })
        .where(eq(priceListVersions.id, live.id));
    }
    await tx.update(priceListVersions).set({ status: 'live' })
      .where(eq(priceListVersions.id, id));
    return 'ok';
  });
}

// Goes back one version: the live version becomes 'undone' and the version it
// was built on becomes live again. Only the live version can be undone.
export async function undoVersion(id: number): Promise<boolean> {
  return db.transaction(async (tx) => {
    const live = await findLive(tx);
    if (!live || live.id !== id || live.basedOnVersionId === null) return false;

    await tx.update(priceListVersions).set({ status: 'undone' })
      .where(eq(priceListVersions.id, live.id));
    await tx.update(priceListVersions).set({ status: 'live' })
      .where(eq(priceListVersions.id, live.basedOnVersionId));
    return true;
  });
}

export async function cancelVersion(id: number): Promise<boolean> {
  const deleted = await db.delete(priceListVersions)
    .where(and(eq(priceListVersions.id, id), eq(priceListVersions.status, 'pending')))
    .returning({ id: priceListVersions.id });
  return deleted.length > 0;
}

// A version together with the name of the staff member who uploaded it.
export type UploadedVersion = PriceListVersion & { uploadedByName: string };

const versionsWithUploader = () =>
  db.select({ version: priceListVersions, uploadedByName: accounts.name })
    .from(priceListVersions)
    .innerJoin(accounts, eq(accounts.id, priceListVersions.uploadedBy));

export async function getVersion(id: number): Promise<UploadedVersion | undefined> {
  const [row] = await versionsWithUploader().where(eq(priceListVersions.id, id));
  return row && { ...row.version, uploadedByName: row.uploadedByName };
}

// Everything the preview page shows about one upload: what it changes part by
// part, the prices worth a second look, and whether the live list has moved on
// since the file was uploaded.
export async function reviewVersion(version: PriceListVersion) {
  const partsOf = (versionId: number): Promise<AcceptedRow[]> =>
    db.select({
      partNumber: parts.partNumber, description: parts.description,
      listPriceCents: parts.listPriceCents, stock: parts.stock,
    }).from(parts).where(eq(parts.versionId, versionId)).orderBy(parts.partNumber);

  const after = await partsOf(version.id);
  const before = version.basedOnVersionId === null ? [] : await partsOf(version.basedOnVersionId);
  const [live] = await db.select({ id: priceListVersions.id }).from(priceListVersions)
    .where(eq(priceListVersions.status, 'live'));
  return {
    ...reviewChanges(before, after),
    partsAfter: new Map(after.map((part) => [part.partNumber, part])),
    stale: version.status === 'pending' && (live?.id ?? null) !== version.basedOnVersionId,
  };
}

export async function listVersions(): Promise<UploadedVersion[]> {
  const rows = await versionsWithUploader().orderBy(desc(priceListVersions.id)).limit(20);
  return rows.map((row) => ({ ...row.version, uploadedByName: row.uploadedByName }));
}

// Searches the live version only. The caller turns list prices into the
// garage's own price; this function knows nothing about garages.
export async function searchParts(query: string) {
  const [live] = await db.select({ id: priceListVersions.id }).from(priceListVersions)
    .where(eq(priceListVersions.status, 'live'));
  if (!live) return { hasPriceList: false, parts: [] };

  // Backslash-escape the wildcard characters so they match themselves.
  const pattern = `%${query.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
  const found = await db
    .select({
      partNumber: parts.partNumber,
      description: parts.description,
      listPriceCents: parts.listPriceCents,
      stock: parts.stock,
    })
    .from(parts)
    .where(and(
      eq(parts.versionId, live.id),
      or(ilike(parts.partNumber, pattern), ilike(parts.description, pattern)),
    ))
    .orderBy(parts.partNumber)
    .limit(MAX_RESULTS);
  return { hasPriceList: true, parts: found };
}
