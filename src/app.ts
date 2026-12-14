import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { csrf } from 'hono/csrf';
import { HTTPException } from 'hono/http-exception';
import { secureHeaders } from 'hono/secure-headers';
import { type AppEnv, requireLogin, requireStaff } from './auth.js';
import { loginRoutes } from './routes/login.js';
import { searchRoutes } from './routes/search.js';
import { staffCustomersRoutes } from './routes/staff-customers.js';
import { staffPriceListRoutes, UPLOAD_PATH } from './routes/staff-price-list.js';
import { problem } from './views/problem.js';
import { CSS } from './views/styles.js';

export const app = new Hono<AppEnv>();

// Tells the browser what a page may load: our own script file and the one
// style block in the page frame, named by its fingerprint. Script written into
// a page is refused, and no other site may show these pages inside a frame.
const styleFingerprint = createHash('sha256').update(CSS).digest('base64');
app.use(secureHeaders({
  contentSecurityPolicy: {
    defaultSrc: ["'none'"],
    scriptSrc: ["'self'"],
    styleSrc: [`'sha256-${styleFingerprint}'`],
    imgSrc: ["'self'"],
    connectSrc: ["'self'"],
    formAction: ["'self'"],
    baseUri: ["'none'"],
    frameAncestors: ["'none'"],
  },
  xFrameOptions: 'DENY',
  referrerPolicy: 'same-origin',
}));

// A form is only accepted from one of our own pages. Another website cannot
// make a logged-in browser change a level or confirm an upload.
app.use(csrf({
  origin: (origin, c) => URL.canParse(origin) && new URL(origin).host === new URL(c.req.url).host,
}));

// Every form here is a few short fields. Only the parts upload is bigger, and
// it sets its own limit.
const formLimit = bodyLimit({
  maxSize: 64 * 1024,
  onError: (c) => problem(c, 413, 'Too much data', 'That form was far larger than this site expects, so it was not read.'),
});
app.use((c, next) => (c.req.path === UPLOAD_PATH ? next() : formLimit(c, next)));

// Pages hold prices and account names, so the browser must not keep copies.
// Without this the Back button shows the last page after logging out.
app.use(async (c, next) => {
  await next();
  if (!c.res.headers.has('Cache-Control')) c.header('Cache-Control', 'no-store');
});

// The live search script. It holds no data, so it is served without a login.
const searchScript = readFileSync(new URL('./public/search.js', import.meta.url), 'utf8');
app.get('/assets/search.js', (c) =>
  c.body(searchScript, 200, {
    'Content-Type': 'text/javascript; charset=utf-8',
    'Cache-Control': 'no-cache',
  }),
);
// Browsers ask for this on their own. There is no icon, and saying so quietly
// keeps an error out of the browser's log.
app.get('/favicon.ico', (c) => c.body(null, 204, { 'Cache-Control': 'max-age=86400' }));

app.route('/', loginRoutes);

// Everything below needs a logged-in account.
app.use('*', requireLogin);
app.use('/staff/*', requireStaff);

app.get('/', (c) =>
  c.redirect(c.get('account').role === 'staff' ? '/staff/price-list' : '/search'),
);

app.route('/', searchRoutes);

app.route('/', staffPriceListRoutes);
app.route('/', staffCustomersRoutes);

app.notFound((c) => problem(c, 404, 'Page not found', 'There is nothing at this address.'));

app.onError((error, c) => {
  if (error instanceof HTTPException && error.status === 403) {
    return problem(c, 403, 'Request refused', 'That request did not come from a page on this site, so nothing was changed. Go back and try again.');
  }
  if (error instanceof HTTPException && error.status < 500) {
    return problem(c, 400, 'That did not work', 'The request could not be read. Go back and try again.');
  }
  // The details go to the server log, never onto the page.
  console.error(error);
  return problem(c, 500, 'Something went wrong', 'Nothing was changed. Go back and try again.');
});
