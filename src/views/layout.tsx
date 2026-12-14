import { html } from 'hono/html';
import type { Child } from 'hono/jsx';
import type { Account } from '../db/schema.js';
import { CSS } from './styles.js';

export type Flash = { kind: 'ok' | 'error'; text: string };
export type NavItem = 'search' | 'price-list' | 'customers';

export const capitalise = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

function Brand() {
  return (
    <>
      <span class="brand-mark" aria-hidden="true">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round">
          <circle cx="12" cy="12" r="8" />
          <circle cx="12" cy="12" r="2.5" />
          <path d="M12 4v5.5M12 14.5V20M4 12h5.5M14.5 12H20" />
        </svg>
      </span>
      <span>
        Ballykeel Motor Factors
        <small>Trade price checker</small>
      </span>
    </>
  );
}

// The frame shared by every page. Hono JSX escapes all text, so nothing typed
// by a user or read from a file can become HTML on the page.
export function Layout(props: {
  title: string;
  subtitle?: string;
  back?: { href: string; text: string };
  nav?: NavItem;
  script?: string;
  account?: Account;
  flash?: Flash;
  children?: Child;
}) {
  const { title, subtitle, back, nav, script, account, flash, children } = props;
  const link = (item: NavItem, href: string, text: string) => (
    <a href={href} class={nav === item ? 'active' : undefined}>{text}</a>
  );

  // The doctype line is fixed text; everything after it is escaped JSX.
  return html`<!DOCTYPE html>${(
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{title} | Ballykeel Motor Factors</title>
        <style>{CSS}</style>
        {script && <script src={script} defer></script>}
      </head>
      {account ? (
        <body>
          <header class="topbar">
            <div class="wrap">
              <a class="brand" href="/"><Brand /></a>
              <nav class="nav">
                {account.role === 'garage' ? (
                  link('search', '/search', 'Price lookup')
                ) : (
                  <>
                    {link('price-list', '/staff/price-list', 'Price list')}
                    {link('customers', '/staff/customers', 'Customers')}
                  </>
                )}
              </nav>
              <div class="who">
                <span>{account.name}</span>
                {account.priceLevel ? (
                  <span class={`pill ${account.priceLevel}`}>{capitalise(account.priceLevel)}</span>
                ) : (
                  <span class="pill staff">Staff</span>
                )}
                <form method="post" action="/logout">
                  <button type="submit" class="ghost">Log out</button>
                </form>
              </div>
            </div>
          </header>
          <main class="wrap">
            <div class="page-head">
              {back && <a class="back" href={back.href}>{back.text}</a>}
              <h1>{title}</h1>
              {subtitle && <p>{subtitle}</p>}
            </div>
            {flash && <div class={`flash ${flash.kind}`} role="status">{flash.text}</div>}
            {children}
          </main>
        </body>
      ) : (
        <body class="auth">
          <div class="auth-box">
            <div class="brand"><Brand /></div>
            <div class="card">
              <div class="page-head">
                <h1>{title}</h1>
                {subtitle && <p>{subtitle}</p>}
              </div>
              {flash && <div class={`flash ${flash.kind}`} role="alert">{flash.text}</div>}
              {children}
            </div>
            <p class="auth-foot">Trouble logging in? Ring the trade counter.</p>
          </div>
        </body>
      )}
    </html>
  )}`;
}
