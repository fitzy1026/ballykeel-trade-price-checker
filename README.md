# Ballykeel Motor Factors: trade price checker

A small web app where a garage logs in and looks up its own price for a part, and whether the part is in stock. Counter staff upload the parts list as a CSV file and set each garage's price level.

Built for the WDI Junior Developer practical task. The written answers are in [`docs/reply-to-mary.md`](docs/reply-to-mary.md) and [`docs/note.md`](docs/note.md).

## What you need

- Node 22 or newer
- pnpm
- Docker (for the PostgreSQL database)

## How to run it

```
docker compose up -d
cp .env.example .env
pnpm install
pnpm db:migrate
pnpm seed
pnpm dev
```

Then open http://localhost:3000.

`pnpm seed` wipes the local database, creates the test logins below and loads a starter price list of 15 parts. Run it again any time to get back to a clean start.

The database listens on port 5433, so it does not clash with a PostgreSQL already on your machine.

## Test logins

For local testing only. The seed script refuses to run in production.

| Who | Email | Password | Price level |
|---|---|---|---|
| Counter staff | `staff@ballykeel.test` | `staff-demo-1` | n/a |
| Oakfield Garage | `oakfield@garage.test` | `bronze-demo-1` | Bronze, 10% off |
| Riverside Motors | `riverside@garage.test` | `silver-demo-1` | Silver, 15% off |
| Summit Body Shop | `summit@garage.test` | `gold-demo-1` | Gold, 20% off |

## How to run the tests

```
pnpm test
pnpm typecheck
```

The tests need the Docker database running. They use their own database (`ballykeel_test`), so they never touch the data you see in the browser.

There are 154 tests. The ones that matter most:

- `tests/search.test.ts`: a garage only ever gets its own price, whatever it puts in the address bar.
- `tests/csv.test.ts`: every kind of bad row in a parts file, including the brief's sample.
- `tests/csv-formats.test.ts`: files the way spreadsheets really save them: euro signs, decimal commas, other headings, title and totals rows, semicolons, older Excel encoding.
- `tests/upload-review.test.ts`: which price changes get flagged for a second look, and which uploads get a warning as a whole.
- `tests/staff-price-list.test.ts`: the whole staff flow, including that a flagged price or last year's price list cannot go live without the tick. One test runs a 5,000-part price list through the whole flow.
- `tests/price-list.test.ts`: preview, confirm, cancel and undo of a price list.
- `tests/auth.test.ts`: login, and garages refused on every staff address.
- `tests/security.test.ts`: the attacks the app is built to refuse: a form posted from another website, hidden characters, made-up ids, oversized requests, password guessing.
- `tests/pricing.test.ts`: the discount sums and rounding.

## A five-minute tour

1. Log in as Oakfield Garage and search for `filter`. The oil filter (list price €9.50) shows at €8.55, ex VAT.
2. Log out, log in as Summit Body Shop, and run the same search. The same part shows at €7.60.
3. Log in as staff. On **Price list**, upload `data/sample-parts.csv` (the sample from the brief).
4. Read the preview: 0 new parts, 2 price changes, 1 other change, 1 unchanged, 3 rows rejected, each with its reason. Each price change is listed with the old price, the new price and the percentage. Nothing has changed for garages yet.
5. Press **Make this price list live**. A garage now sees the oil filter at its new price. The brake pads (BRK-1042) keep their old price, because both of their rows were rejected.
6. Press **Undo this upload**. The old prices are back.
7. On **Customers**, move Oakfield Garage to Gold. Its next search shows Gold prices, with no need to log in again.
8. For a harder test, upload `data/messy-parts.csv`, a made-up file of about 180 rows with the kinds of mistakes a real one has. The preview shows 159 rows accepted (148 new parts, 8 price changes), 17 rejected with reasons, 3 values tidied, and 2 prices flagged for a second look. One of those is a new clutch kit keyed at €26.50 when the other clutch kits are around €265. The upload cannot go live until the tick box is ticked.

## Decisions and assumptions

The brief left these open. This is what I chose and why.

- **The same part number twice with different details.** Both rows are rejected and shown to staff with their row numbers. The app does not guess which price is right. The part keeps whatever price it had before. Two rows that are exactly the same count as one.
- **A row with the wrong number of columns** is rejected on its own, before duplicates are compared, because the app cannot be sure which value belongs in which column.
- **Other bad rows** (missing or negative price, price that is not a number, missing part number, stock that is not a whole number) are rejected one by one with a reason. Good rows in the same file still go through.
- **A file that is not a parts file** is refused as a whole, and the message names the column it could not find. Nothing changes.
- **Tidy what can only mean one thing, reject what could mean two.** `€4.20`, `3,10` and `1,250.00` are read as prices and listed in the preview so staff can see what was understood. `1,250` is rejected, because it could be 1250.00 or 1.25, and a wrong guess there is a wrong price on a garage's screen.
- **Headings do not have to be exact.** `Part No`, `SKU`, `Price`, `Qty` and similar are understood. Extra columns are ignored and named. A title row above the headings, blank rows and a totals row are skipped.
- **Staff say what the file is.** "An update" adds and changes parts and leaves the rest alone; this is the default because it cannot remove anything. "The full price list" also takes off parts that are not in the file, and the preview lists every part that would come off before it does. A part whose row was rejected is never taken off; it keeps its current price.
- **Every upload is a version.** Staff see a preview first, the change goes live in one step, and the last upload can be undone.
- **The preview is a review, not a count.** Every price change is listed, biggest first. A price that moved more than 30%, or a new part priced far from the other parts in its family, is flagged, and the upload cannot go live until staff tick that they have checked the flagged prices. The server enforces the tick, not only the page.
- **The upload is also checked as a whole.** A wrong file can be full of prices that each look fine, such as last year's list. So the preview counts how many prices go up and down and shows the typical change, and it stops and asks for the tick when more than a quarter of the price list changes price, when 80% or more of the price changes are decreases (looked at once there are 20 or more changes), or when a full price list would take more than a tenth of the parts off. These numbers are my judgement; a real client would tune them.
- **Every upload shows who uploaded it**, on the preview and in the upload history.
- **Rejected rows do not mean redoing the file.** Staff download the rejected rows as a small file with the reason beside each, correct them, and upload that file as an update.
- **Stock shows as "In stock" or "Out of stock"**, not the count. The brief asks "whether it's in stock", and a trade counter may not want every garage seeing exact stock numbers.
- **Money is held in whole cents** and the discount is rounded to the nearest cent, half a cent rounding up. All prices are ex VAT and the page says so.
- **Prices are worked out on the server** from the logged-in garage's level, which is read from the database on every request.
- **No React.** The server builds the pages itself (Hono with JSX). The only script in the browser is one small file for live search, so a second app in the browser would have been more code to explain and to get wrong. The stack is otherwise WDI's: TypeScript, Node, PostgreSQL, Drizzle, Zod, Vitest.

## Security

What the app does to stay safe, each with a test behind it.

- **Prices come from the server.** The garage's level is read from the database using the login, never from anything the browser sends.
- **Every staff address checks for staff.** A garage that types a staff address gets a "Staff only" page and nothing else.
- **A form posted from another website is refused.** Every change (upload, confirm, undo, level change, log out) is a form post, and the server only accepts one that came from its own pages.
- **Password guessing is slowed down.** After 10 wrong passwords for an email, that email is locked for 15 minutes. The login message never says whether an email exists, and a wrong email takes as long to answer as a wrong password.
- **Passwords and logins.** Passwords are stored scrambled (scrypt), never as typed. The login cookie cannot be read by scripts, and only a scrambled copy of it is kept in the database. Logins run out after 8 hours.
- **The browser is told to be strict.** Pages may only run the app's own script and styles, cannot be shown inside another site, and are not kept by the browser, so the Back button shows nothing after logging out.
- **Odd input is handled, not crashed on.** Hidden control characters, huge or made-up ids, and oversized requests all get a clear refusal page.
- **The rejected rows file is safe to open in Excel.** A cell that a spreadsheet would run as a formula is defused.

## Known limits

- Live search asks the server after a short pause in typing, not on every key. The search itself still reads through the live price list for each new question. That is quick for a few thousand parts; a much bigger list would want a search index in the database.
- The count of wrong passwords is kept in the memory of the one server, so it starts again if the server restarts, and it would need a shared store if there were several servers. Someone who knows a garage's email can also lock that garage out for 15 minutes by guessing on purpose.
- No record of who changed a garage's level, or when.
- Each version stores a full copy of the price list. That is fine for a few thousand parts and a few uploads a week. Old versions would need clearing out in time.
- Undo goes back one version at a time.
- Uploads must be CSV. An Excel workbook (.xlsx) is recognised and staff are told to save it as CSV; reading it directly is a next step.
- Rejected rows are fixed in the spreadsheet, not in the app.
- The 30% flag and the whole-upload warning levels are fixed numbers. A real client would want to set them.
- The warnings make staff stop and look. They do not block. Staff can still tick the box and put a wrong file live, which is why undo is there. A wrong file that changes only a few prices by small amounts gets no warning at all.
- The history shows who uploaded a file, not who confirmed or undid it.
- Files up to 5 MB and 50,000 rows. Each list in the preview shows its first 200 lines.
- No sign-up or password reset (the brief says not to build them). Accounts come from the seed script.
- The customers page is one plain list. With 150 garages it would want a search box.

## Where things are

| File | Job |
|---|---|
| `src/pricing.ts` | The three price levels, the discount sum, euro formatting |
| `src/csv.ts` | Reads a parts file, tidies what is safe to tidy, and sorts good rows from bad |
| `src/upload-review.ts` | Compares an upload with the current list and flags prices that need a second look |
| `src/price-list.ts` | Price list versions: create, confirm, cancel, undo, search |
| `src/auth.ts` | Password hashing, login sessions, the "logged in" and "staff only" checks |
| `src/db/schema.ts` | The database tables and their rules |
| `src/db/client.ts` | The database connection |
| `src/routes/login.tsx` | Login and logout |
| `src/routes/search.tsx` | The garage price lookup page |
| `src/public/search.js` | Live search in the browser: results as you type and the suggestion list |
| `src/routes/staff-price-list.tsx` | Staff upload, confirm, cancel, undo, download of rejected rows |
| `src/views/upload-preview.tsx` | The preview page staff read before an upload goes live |
| `src/routes/staff-customers.tsx` | Staff change a garage's price level |
| `src/views/layout.tsx` | The page frame shared by every page |
| `src/views/styles.ts` | The look of the app: colours, spacing, buttons, tables |
| `src/app.ts`, `src/server.ts` | Puts the app together and starts it |
| `scripts/migrate.ts`, `scripts/seed.ts` | Database setup and test data |
| `drizzle/` | The database migration |
| `data/sample-parts.csv` | The sample file from the brief |
| `data/starter-parts.csv` | The starter price list the seed loads |
| `data/messy-parts.csv` | A made-up, realistic file with mistakes in it, for trying the upload review |
| `tests/` | The automated tests |
| `docs/` | Reply to Mary and the note |
