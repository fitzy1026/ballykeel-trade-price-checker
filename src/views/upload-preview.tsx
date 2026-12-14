import type { Child } from 'hono/jsx';
import type { Account, PriceListVersion } from '../db/schema.js';
import type { reviewVersion, UploadedVersion } from '../price-list.js';
import { formatEuro } from '../pricing.js';
import { BIG_CHANGE_PERCENT, formatPercent } from '../upload-review.js';
import { type Flash, Layout } from './layout.js';

// Long lists are cut off on screen at this many rows.
const LIST_LIMIT = 200;

const STATUS_LABEL = { pending: 'Pending', live: 'Live', replaced: 'Replaced', undone: 'Undone' };

export const formatTime = (date: Date) =>
  date.toLocaleString('en-IE', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Dublin' });

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function StatusPill(props: { status: PriceListVersion['status'] }) {
  return (
    <span class={`pill ${props.status}`}>
      {props.status === 'live' && <span class="dot" />}
      {STATUS_LABEL[props.status]}
    </span>
  );
}

function Section(props: { title: string; note: string; total: number; open?: boolean; children?: Child }) {
  return (
    <details class="card flush" open={props.open}>
      <summary class="card-head">
        <h2>{props.title} ({props.total})</h2>
        <span class="muted small">
          {props.total > LIST_LIMIT ? `Showing the first ${LIST_LIMIT}. ` : ''}{props.note}
        </span>
        <span class="toggle">
          <span class="when-closed">Show</span>
          <span class="when-open">Hide</span>
        </span>
      </summary>
      <div class="table-scroll">{props.children}</div>
    </details>
  );
}

function Change(props: { percent: number }) {
  return <span class={props.percent > 0 ? 'up' : 'down'}>{formatPercent(props.percent)}</span>;
}

type Review = Awaited<ReturnType<typeof reviewVersion>>;

// The page staff read before an upload goes live, and afterwards as a record
// of what that upload changed.
export function VersionPage(props: {
  account: Account;
  version: UploadedVersion;
  review: Review;
  flash?: Flash;
}) {
  const { version, review } = props;
  const { summary } = version;
  const pending = version.status === 'pending';
  const base = `/staff/price-list/versions/${version.id}`;
  const fullList = summary.mode === 'replace';
  const tidied = summary.tidied ?? [];
  const changesNothing =
    review.added.length + review.priceChanges.length + review.otherChanges.length + review.removed.length === 0;
  // Parts on the list before that this file did not mention.
  const notInFile = fullList
    ? review.removed.length
    : review.totalBefore - summary.priceChanged - summary.otherChanged - summary.unchanged;
  const stats = [
    { n: summary.added, label: 'New parts' },
    { n: summary.priceChanged, label: 'Price changes' },
    { n: summary.otherChanged, label: 'Description or stock changes' },
    { n: summary.unchanged, label: 'Unchanged' },
  ];

  return (
    <Layout
      title={pending ? 'Upload preview' : 'Upload details'}
      subtitle={`${version.fileName}, uploaded ${formatTime(version.createdAt)} by ${version.uploadedByName}`}
      back={{ href: '/staff/price-list', text: 'Back to price list' }}
      nav="price-list"
      account={props.account}
      flash={props.flash}
    >
      <div class="stats">
        {stats.map((stat) => (
          <div class="stat">
            <strong>{stat.n}</strong>
            <span>{stat.label}</span>
          </div>
        ))}
        <div class={summary.rejected.length > 0 ? 'stat alert' : 'stat'}>
          <strong>{summary.rejected.length}</strong>
          <span>Rows rejected</span>
        </div>
      </div>

      <div class="card">
        <div class="row">
          <StatusPill status={version.status} />
          <span>
            In this file: {count(summary.added, 'new part', 'new parts')},{' '}
            {count(summary.priceChanged, 'price change', 'price changes')},{' '}
            {count(summary.otherChanged, 'other change', 'other changes')} (description or stock),{' '}
            {summary.unchanged} unchanged, {count(summary.rejected.length, 'row rejected', 'rows rejected')}.
          </span>
        </div>
        <ul class="points">
          <li>
            {fullList ? 'Uploaded as the full list. ' : 'Uploaded as an update. '}
            The price list {pending ? 'would have' : 'had'} {count(review.totalAfter, 'part', 'parts')} after
            this upload ({review.totalBefore} before).
          </li>
          {notInFile > 0 && (
            <li>
              {fullList
                ? `${count(notInFile, 'part is', 'parts are')} not in this file and ${pending ? 'will come' : 'came'} off the price list. They are listed below.`
                : `${count(notInFile, 'part', 'parts')} on the price list ${notInFile === 1 ? 'is' : 'are'} not in this file and ${notInFile === 1 ? 'keeps its' : 'keep their'} current price and stock.`}
            </li>
          )}
          {tidied.length > 0 && (
            <li>
              {count(tidied.length, 'value was', 'values were')} written in a different format and read
              anyway (a euro sign, for example). They are listed below.
            </li>
          )}
          {(summary.skippedRows ?? 0) > 0 && (
            <li>{count(summary.skippedRows!, 'empty or totals row was', 'empty or totals rows were')} skipped.</li>
          )}
          {(summary.columnNotes ?? []).map((note) => <li>{note}.</li>)}
        </ul>

        {pending && review.stale && (
          <div class="warn-box">
            <strong>This preview is out of date.</strong>
            The price list changed after this file was uploaded, so it can no longer go live. Cancel
            it and upload the file again.
          </div>
        )}
        {pending && !review.stale && changesNothing && (
          <p class="hint">This file would change nothing. Every part in it already matches the price list.</p>
        )}
        {pending && (
          <form method="post" action={`${base}/confirm`} id="confirm">
            {review.warnings.length > 0 && !review.stale && (
              <div class="warn-box">
                <strong>Stop and check this is the right file before it goes live.</strong>
                <ul class="points">
                  {review.warnings.map((warning) => <li>{warning}.</li>)}
                  {review.flags.length > 0 && (
                    <li>
                      {count(review.flags.length, 'price needs', 'prices need')} a second look. They are
                      listed first, below.
                    </li>
                  )}
                </ul>
                If this is the wrong file, cancel and upload the right one. Nothing has changed yet.
                <label class="check">
                  <input type="checkbox" name="checked" value="yes" required />
                  I have checked this is the right file and the prices are right
                </label>
              </div>
            )}
            {review.warnings.length === 0 && review.flags.length > 0 && !review.stale && (
              <div class="warn-box">
                <strong>
                  {count(review.flags.length, 'price needs', 'prices need')} a second look before this goes live.
                </strong>
                They are listed first, below. If one is wrong, cancel, fix the spreadsheet and upload again.
                <label class="check">
                  <input type="checkbox" name="checked" value="yes" required />
                  I have checked the flagged prices and they are right
                </label>
              </div>
            )}
            <p class="hint">Nothing has changed for garages yet.</p>
            <div class="row">
              {!review.stale && <button type="submit">Make this price list live</button>}
              <button type="submit" class="secondary" formaction={`${base}/cancel`} formnovalidate>
                Cancel upload
              </button>
            </div>
          </form>
        )}
      </div>

      {review.flags.length > 0 && (
        <Section
          title="Check these first" total={review.flags.length} open
          note={`Prices that moved more than ${BIG_CHANGE_PERCENT}%, or look out of line for a new part.`}
        >
          <table class="flagged">
            <thead>
              <tr>
                <th>Part number</th>
                <th>Description</th>
                <th class="num">Old price</th>
                <th class="num">New price</th>
                <th>Why it is flagged</th>
              </tr>
            </thead>
            <tbody>
              {review.flags.slice(0, LIST_LIMIT).map((flag) => (
                <tr>
                  <td class="code">{flag.partNumber}</td>
                  <td>{flag.description}</td>
                  <td class="num">{flag.oldCents === null ? 'New' : formatEuro(flag.oldCents)}</td>
                  <td class="num price">{formatEuro(flag.newCents)}</td>
                  <td>{flag.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      )}

      {summary.rejected.length > 0 && (
        <Section
          title="Rejected rows" total={summary.rejected.length} open
          note="Left out of this upload. Everything else can still go live."
        >
          <div class="fix">
            <p>
              No need to redo the whole file. Download these rows, correct them, and upload that small
              file as an update.
            </p>
            <a class="btn secondary" href={`${base}/rejected.csv`}>Download rejected rows</a>
          </div>
          <table>
            <thead>
              <tr>
                <th>Row</th>
                <th>Part number</th>
                <th>Problem</th>
                <th>What garages see meanwhile</th>
              </tr>
            </thead>
            <tbody>
              {summary.rejected.slice(0, LIST_LIMIT).map((row) => {
                const current = row.partNumber ? review.partsAfter.get(row.partNumber) : undefined;
                return (
                  <tr>
                    <td>{row.row}</td>
                    <td class="code">{row.partNumber ?? ''}</td>
                    <td>{row.reason}</td>
                    <td class="muted">
                      {current ? `Current price, ${formatEuro(current.listPriceCents)} list` : 'Not on the price list'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Section>
      )}

      {review.priceChanges.length > 0 && (
        <Section title="Price changes" total={review.priceChanges.length} open note="Biggest change first.">
          <p class="tally">
            {review.pricesDown} down, {review.pricesUp} up. Typical change {formatPercent(review.typicalPercent ?? 0)}.
          </p>
          <table>
            <thead>
              <tr>
                <th>Part number</th>
                <th>Description</th>
                <th class="num">Old price</th>
                <th class="num">New price</th>
                <th class="num">Change</th>
              </tr>
            </thead>
            <tbody>
              {review.priceChanges.slice(0, LIST_LIMIT).map((change) => (
                <tr>
                  <td class="code">{change.part.partNumber}</td>
                  <td>{change.part.description}</td>
                  <td class="num">{formatEuro(change.oldCents)}</td>
                  <td class="num price">{formatEuro(change.part.listPriceCents)}</td>
                  <td class="num"><Change percent={change.percent} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      )}

      {review.removed.length > 0 && (
        <Section title="Coming off the price list" total={review.removed.length} open note="Not in the uploaded file.">
          <table>
            <thead>
              <tr>
                <th>Part number</th>
                <th>Description</th>
                <th class="num">List price</th>
                <th class="num">Stock</th>
              </tr>
            </thead>
            <tbody>
              {review.removed.slice(0, LIST_LIMIT).map((part) => (
                <tr>
                  <td class="code">{part.partNumber}</td>
                  <td>{part.description}</td>
                  <td class="num">{formatEuro(part.listPriceCents)}</td>
                  <td class="num">{part.stock}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      )}

      {review.added.length > 0 && (
        <Section title="New parts" total={review.added.length} note="List prices, ex VAT.">
          <table>
            <thead>
              <tr>
                <th>Part number</th>
                <th>Description</th>
                <th class="num">List price</th>
                <th class="num">Stock</th>
              </tr>
            </thead>
            <tbody>
              {review.added.slice(0, LIST_LIMIT).map((part) => (
                <tr>
                  <td class="code">{part.partNumber}</td>
                  <td>{part.description}</td>
                  <td class="num">{formatEuro(part.listPriceCents)}</td>
                  <td class="num">{part.stock}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      )}

      {review.otherChanges.length > 0 && (
        <Section title="Description or stock changes" total={review.otherChanges.length} note="Price unchanged.">
          <table>
            <thead>
              <tr>
                <th>Part number</th>
                <th>Description</th>
                <th class="num">Stock</th>
              </tr>
            </thead>
            <tbody>
              {review.otherChanges.slice(0, LIST_LIMIT).map(({ before, after }) => (
                <tr>
                  <td class="code">{after.partNumber}</td>
                  <td>
                    {after.description}
                    {before.description !== after.description && <span class="sub">Was: {before.description}</span>}
                  </td>
                  <td class="num">
                    {before.stock === after.stock ? after.stock : `${before.stock} to ${after.stock}`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      )}

      {tidied.length > 0 && (
        <Section title="Values read in a different format" total={tidied.length} note="Accepted. Check they were read the way you meant.">
          <table>
            <thead>
              <tr>
                <th>Row</th>
                <th>Part number</th>
                <th>What was read</th>
              </tr>
            </thead>
            <tbody>
              {tidied.slice(0, LIST_LIMIT).map((row) => (
                <tr>
                  <td>{row.row}</td>
                  <td class="code">{row.partNumber}</td>
                  <td>{row.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      )}
    </Layout>
  );
}
