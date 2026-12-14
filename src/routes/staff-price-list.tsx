import { type Context, Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { AppEnv } from '../auth.js';
import { MAX_FILE_BYTES, parseFile, type RejectedRow } from '../csv.js';
import type { Account } from '../db/schema.js';
import {
  cancelVersion, confirmVersion, createPendingVersion, getVersion, listVersions, reviewVersion, undoVersion,
  type UploadedVersion,
} from '../price-list.js';
import { type Flash, Layout } from '../views/layout.js';
import { problem } from '../views/problem.js';
import { formatTime, StatusPill, VersionPage } from '../views/upload-preview.js';
import { idFrom } from './id.js';

export const UPLOAD_PATH = '/staff/price-list/upload';
// The most the server will take in before giving up on an upload. It is above
// the 5 MB file limit so that a file a little too big still gets a clear message.
const MAX_UPLOAD_BYTES = 4 * MAX_FILE_BYTES;

const versionId = (c: Context) => idFrom(c.req.param('id'));
const badId = (c: Context<AppEnv>) => problem(c, 400, 'Upload not found', 'That is not a valid upload number.');
const noSuchUpload = (c: Context<AppEnv>) => problem(c, 404, 'Upload not found', 'That upload does not exist.');
const notWaiting = (c: Context<AppEnv>) =>
  problem(c, 400, 'Nothing to do', 'That upload is not waiting to be confirmed. It may already be live or cancelled.');

// The flash text is chosen from this fixed list; text from the address is never shown.
const DONE_MESSAGES: Record<string, Flash> = {
  confirmed: { kind: 'ok', text: 'The new price list is live.' },
  cancelled: { kind: 'ok', text: 'Upload cancelled. Nothing changed.' },
  undone: { kind: 'ok', text: 'Undone. The previous price list is live again.' },
  stale: {
    kind: 'error',
    text: 'The price list changed after this file was uploaded. Please upload it again.',
  },
};

function PriceListPage(props: { account: Account; versions: UploadedVersion[]; flash?: Flash }) {
  const live = props.versions.find((version) => version.status === 'live');
  const pending = props.versions.filter((version) => version.status === 'pending');
  return (
    <Layout
      title="Price list"
      subtitle="Upload the parts file, check the preview, then make it live for garages."
      nav="price-list"
      account={props.account}
      flash={props.flash}
    >
      {pending.map((version) => (
        <div class="notice">
          <p>
            <strong>{version.fileName} is waiting for your decision</strong>
            Uploaded {formatTime(version.createdAt)} by {version.uploadedByName}. Garages still see the current prices.
          </p>
          <a class="btn" href={`/staff/price-list/versions/${version.id}`}>Review upload</a>
        </div>
      ))}

      <div class="grid-2">
        <div class="card">
          <h2>Upload a parts file</h2>
          <p class="muted">
            A CSV file with a part number, description, list price and stock column. You will see
            every change before anything changes for garages.
          </p>
          <form method="post" action={UPLOAD_PATH} enctype="multipart/form-data">
            <div class="drop">
              <label for="file">Parts file (.csv, up to 5 MB)</label>
              <input id="file" type="file" name="file" accept=".csv,text/csv" required />
            </div>
            <fieldset class="modes">
              <legend>What is in this file?</legend>
              <label>
                <input type="radio" name="mode" value="merge" checked />
                <span>
                  <strong>An update</strong>
                  New parts are added and parts in the file are updated. Everything else stays as it is.
                </span>
              </label>
              <label>
                <input type="radio" name="mode" value="replace" />
                <span>
                  <strong>The full price list</strong>
                  As above, and parts that are not in the file come off the price list.
                </span>
              </label>
            </fieldset>
            <button type="submit">Upload and preview</button>
          </form>
        </div>

        <div class="card">
          <h2>Live now</h2>
          {live ? (
            <>
              <p class="muted">This is the price list garages are searching.</p>
              <div class="facts">
                <div><span>File</span><strong>{live.fileName}</strong></div>
                <div><span>Uploaded</span><strong>{formatTime(live.createdAt)}</strong></div>
                <div><span>Uploaded by</span><strong>{live.uploadedByName}</strong></div>
                <div><span>Status</span><StatusPill status="live" /></div>
              </div>
              {live.basedOnVersionId !== null && (
                <p class="muted small">
                  Wrong file? Use "Undo this upload" in the table below to put the previous list back.
                </p>
              )}
            </>
          ) : (
            <p class="muted">No price list is live yet. Garages cannot look up prices until one is.</p>
          )}
        </div>
      </div>

      <div class="card flush">
        <div class="card-head">
          <h2>Upload history</h2>
          <span class="muted small">Newest first</span>
        </div>
        {props.versions.length === 0 ? (
          <div class="empty">
            <strong>No uploads yet.</strong>
            Upload a parts file above to get started.
          </div>
        ) : (
          <div class="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Uploaded</th>
                  <th>By</th>
                  <th>File</th>
                  <th>Status</th>
                  <th class="num">New</th>
                  <th class="num">Price changes</th>
                  <th class="num">Removed</th>
                  <th class="num">Rejected</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {props.versions.map((version) => (
                  <tr>
                    <td>{formatTime(version.createdAt)}</td>
                    <td>{version.uploadedByName}</td>
                    <td><a href={`/staff/price-list/versions/${version.id}`}>{version.fileName}</a></td>
                    <td><StatusPill status={version.status} /></td>
                    <td class="num">{version.summary.added}</td>
                    <td class="num">{version.summary.priceChanged}</td>
                    <td class="num">{version.summary.removed ?? 0}</td>
                    <td class="num">{version.summary.rejected.length}</td>
                    <td class="num">
                      {version.status === 'pending' && (
                        <a href={`/staff/price-list/versions/${version.id}`}>Preview</a>
                      )}
                      {version.status === 'live' && version.basedOnVersionId !== null && (
                        <form method="post" action={`/staff/price-list/versions/${version.id}/undo`} class="inline">
                          <button type="submit" class="danger small">Undo this upload</button>
                        </form>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Layout>
  );
}

export const staffPriceListRoutes = new Hono<AppEnv>();

staffPriceListRoutes.get('/staff/price-list', async (c) => {
  const flash = DONE_MESSAGES[c.req.query('done') ?? ''];
  return c.html(
    <PriceListPage account={c.get('account')} versions={await listVersions()} flash={flash} />,
  );
});

const refuseUpload = async (c: Context<AppEnv>, text: string) =>
  c.html(
    <PriceListPage account={c.get('account')} versions={await listVersions()} flash={{ kind: 'error', text }} />,
    400,
  );

const uploadLimit = bodyLimit({
  maxSize: MAX_UPLOAD_BYTES,
  onError: (c) => refuseUpload(c, 'The file is larger than 5 MB.'),
});

staffPriceListRoutes.post(UPLOAD_PATH, uploadLimit, async (c) => {
  const account = c.get('account');
  const refuse = (text: string) => refuseUpload(c, text);

  const body = await c.req.parseBody();
  const file = body.file;
  if (!(file instanceof File)) return refuse('Choose a CSV file first.');
  if (file.size > MAX_FILE_BYTES) return refuse('The file is larger than 5 MB.');

  const parsed = parseFile(new Uint8Array(await file.arrayBuffer()));
  if (!parsed.ok) return refuse(parsed.error);

  const id = await createPendingVersion({
    accountId: account.id,
    // A file name can hold anything, so hidden control characters are dropped.
    fileName: file.name.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 200) || 'upload.csv',
    accepted: parsed.accepted,
    rejected: parsed.rejected,
    mode: body.mode === 'replace' ? 'replace' : 'merge',
    tidied: parsed.tidied,
    skippedRows: parsed.skippedRows,
    columnNotes: parsed.columnNotes,
  });
  return c.redirect(`/staff/price-list/versions/${id}`);
});

staffPriceListRoutes.get('/staff/price-list/versions/:id', async (c) => {
  const id = versionId(c);
  if (id === null) return badId(c);
  const version = await getVersion(id);
  if (!version) return noSuchUpload(c);
  return c.html(
    <VersionPage account={c.get('account')} version={version} review={await reviewVersion(version)} />,
  );
});

// A spreadsheet treats a cell starting with one of these as a formula, so
// text from an uploaded file is never handed back in that form. A plain
// negative number such as -5 is the one thing left alone.
const startsFormula = (text: string) =>
  /^[=+@\t\r]/.test(text) || (text.startsWith('-') && !/^-\d+([.,]\d+)?$/.test(text));
const safeCell = (text: string) => (startsFormula(text) ? `'${text}` : text);
const csvLine = (cells: string[]) =>
  cells.map((cell) => `"${safeCell(cell).replaceAll('"', '""')}"`).join(',');

// The rejected rows as a small file staff can correct and upload as an update.
// The "problem" column is ignored when the file comes back.
function rejectedCsv(rejected: RejectedRow[]): string {
  const lines = rejected.map((row) =>
    csvLine([`Row ${row.row}: ${row.reason}`, ...(row.cells ?? [row.partNumber ?? ''])]));
  const all = ['problem,part_number,description,list_price,stock', ...lines];
  // The marker at the start tells Excel the file is UTF-8.
  return `\ufeff${all.join('\r\n')}\r\n`;
}

staffPriceListRoutes.get('/staff/price-list/versions/:id/rejected.csv', async (c) => {
  const id = versionId(c);
  if (id === null) return badId(c);
  const version = await getVersion(id);
  if (!version) return noSuchUpload(c);
  c.header('Content-Type', 'text/csv; charset=utf-8');
  c.header('Content-Disposition', `attachment; filename="rejected-rows-upload-${id}.csv"`);
  return c.body(rejectedCsv(version.summary.rejected));
});

staffPriceListRoutes.post('/staff/price-list/versions/:id/confirm', async (c) => {
  const id = versionId(c);
  if (id === null) return badId(c);
  const version = await getVersion(id);
  // A second click on the button, or a refresh, lands here after it already went live.
  if (version?.status === 'live') return c.redirect('/staff/price-list?done=confirmed');
  if (version?.status !== 'pending') return notWaiting(c);

  // Checked here as well as in the browser: flagged prices, and an upload that
  // changes a lot at once, cannot go live unseen.
  const review = await reviewVersion(version);
  const needsTick = review.flags.length + review.warnings.length > 0;
  if (needsTick && !review.stale && (await c.req.parseBody()).checked !== 'yes') {
    const flash: Flash = {
      kind: 'error',
      text: review.warnings.length > 0
        ? 'Tick the box to say you have checked this upload, then confirm again.'
        : 'Tick the box to say you have checked the flagged prices, then confirm again.',
    };
    return c.html(<VersionPage account={c.get('account')} version={version} review={review} flash={flash} />, 400);
  }

  const result = await confirmVersion(id);
  if (result === 'not_pending') return notWaiting(c);
  return c.redirect(`/staff/price-list?done=${result === 'ok' ? 'confirmed' : 'stale'}`);
});

staffPriceListRoutes.post('/staff/price-list/versions/:id/cancel', async (c) => {
  const id = versionId(c);
  if (id === null) return badId(c);
  if (!(await cancelVersion(id))) return notWaiting(c);
  return c.redirect('/staff/price-list?done=cancelled');
});

staffPriceListRoutes.post('/staff/price-list/versions/:id/undo', async (c) => {
  const id = versionId(c);
  if (id === null) return badId(c);
  if (!(await undoVersion(id))) return problem(c, 400, 'Nothing to undo', 'Only the live price list can be undone.');
  return c.redirect('/staff/price-list?done=undone');
});
