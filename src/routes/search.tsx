import { Hono } from 'hono';
import type { AppEnv } from '../auth.js';
import type { Account } from '../db/schema.js';
import { MAX_RESULTS, searchParts } from '../price-list.js';
import { DISCOUNT_PERCENT, formatEuro, netPriceCents, type PriceLevel } from '../pricing.js';
import { capitalise, Layout } from '../views/layout.js';

const MAX_QUERY_LENGTH = 100;

type Garage = Account & { priceLevel: PriceLevel };

// The level comes from the logged-in account, read from the database for this
// request. The search text is the only thing taken from the browser.
async function runSearch(account: Garage, rawQuery: string | undefined) {
  // Hidden control characters are never part of a part number, and the
  // database cannot take some of them, so they count as spaces.
  const q = (rawQuery ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, MAX_QUERY_LENGTH);
  const result = q.length >= 2 ? await searchParts(q) : null;
  return { account, q, result };
}

// Everything under the search box. The full page and the live search both use
// this, so a garage sees exactly the same answer either way.
function SearchResults(props: Awaited<ReturnType<typeof runSearch>>) {
  const { account, q, result } = props;
  const level = account.priceLevel;
  return (
    <>
      {q.length === 0 && (
        <div class="card empty">
          <strong>Look up a part</strong>
          Search by part number or by any word in the description. You will see your own trade
          price and whether the part is in stock.
        </div>
      )}
      {q.length === 1 && (
        <div class="card empty">
          <strong>Type at least 2 characters.</strong>
          One letter matches too many parts to be useful.
        </div>
      )}
      {result && !result.hasPriceList && (
        <div class="card empty">
          <strong>No price list is available yet.</strong>
          Please ring the counter.
        </div>
      )}
      {result && result.hasPriceList && result.parts.length === 0 && (
        <div class="card empty">
          <strong>No parts found for "{q}".</strong>
          Check the spelling, or try fewer letters of the part number.
        </div>
      )}
      {result && result.parts.length > 0 && (
        <div class="card flush">
          <div class="card-head">
            <h2>
              {result.parts.length} {result.parts.length === 1 ? 'match' : 'matches'} for "{q}"
            </h2>
            <span class="muted small">Prices for {account.name}, ex VAT</span>
          </div>
          <div class="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Part number</th>
                  <th>Description</th>
                  <th>Stock</th>
                  <th class="num">Your price (ex VAT)</th>
                </tr>
              </thead>
              <tbody>
                {result.parts.map((part) => (
                  <tr data-part={part.partNumber} data-description={part.description}>
                    <td class="code">{part.partNumber}</td>
                    <td>{part.description}</td>
                    <td>
                      {part.stock > 0 ? (
                        <span class="pill ok"><span class="dot" />In stock</span>
                      ) : (
                        <span class="pill bad"><span class="dot" />Out of stock</span>
                      )}
                    </td>
                    <td class="num price">{formatEuro(netPriceCents(part.listPriceCents, level))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {result && result.parts.length === MAX_RESULTS && (
        <p class="muted small">Showing the first {MAX_RESULTS} matches. Narrow your search to see others.</p>
      )}
    </>
  );
}

const isGarage = (account: Account): account is Garage =>
  account.role === 'garage' && account.priceLevel !== null;

export const searchRoutes = new Hono<AppEnv>();

searchRoutes.get('/search', async (c) => {
  const account = c.get('account');
  if (!isGarage(account)) return c.redirect('/staff/price-list');

  const found = await runSearch(account, c.req.query('q'));
  const level = account.priceLevel;

  return c.html(
    <Layout title="Price lookup" nav="search" account={account} script="/assets/search.js">
      <div class="card">
        <form method="get" action="/search" data-live-search>
          <label for="q">Part number or description</label>
          <div class="searchbar">
            <div class="suggest-wrap">
              <input
                id="q" name="q" type="search" value={found.q} maxlength={MAX_QUERY_LENGTH}
                placeholder="Try a part number, or a word like filter" autofocus
              />
              <ul id="suggest" class="suggest" role="listbox" aria-label="Closest matches" hidden></ul>
            </div>
            <button type="submit">Search</button>
          </div>
        </form>
        <div class="level-strip small">
          <span class={`pill ${level}`}>{capitalise(level)}</span>
          <span>
            Price level: {capitalise(level)} ({DISCOUNT_PERCENT[level]}% off list). All prices are ex VAT.
          </span>
        </div>
      </div>

      <div id="results" aria-live="polite">
        <SearchResults {...found} />
      </div>
    </Layout>,
  );
});

// Only the results, with no page around them. The live search asks for this
// as the garage types. Same login check and same pricing as the full page.
searchRoutes.get('/search/results', async (c) => {
  const account = c.get('account');
  if (!isGarage(account)) return c.text('Price lookup is for garage accounts.', 403);

  c.header('Cache-Control', 'no-store');
  return c.html(<SearchResults {...(await runSearch(account, c.req.query('q')))} />);
});
