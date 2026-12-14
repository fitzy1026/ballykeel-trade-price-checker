// The whole look of the app. It is placed inside a <style> tag as escaped text,
// so it must not use quote marks, the "greater than" sign or the "and" sign.
export const CSS = `
  :root {
    --bg: #f3f5f9; --card: #ffffff; --ink: #0f172a; --muted: #5b6678; --line: #e2e7ee;
    --brand: #1e40af; --brand-dark: #1e3a8a; --brand-soft: #e8eefc; --accent: #f59e0b;
    --ok: #15803d; --ok-bg: #e7f6ec; --bad: #b42318; --bad-bg: #fdecea;
    --warn: #8a5a00; --warn-bg: #fff4d6; --quiet: #475569; --quiet-bg: #eceff4;
    --radius: 12px;
    --shadow: 0 1px 2px rgba(15, 23, 42, .06), 0 6px 20px rgba(15, 23, 42, .06);
  }
  * { box-sizing: border-box; }
  html { -webkit-text-size-adjust: 100%; }
  body {
    margin: 0; background: var(--bg); color: var(--ink); line-height: 1.5; font-size: 16px;
    font-family: system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif;
  }
  a { color: var(--brand); text-decoration: none; font-weight: 600; }
  a:hover { text-decoration: underline; }
  h1 { font-size: 28px; line-height: 1.2; margin: 0; letter-spacing: -.02em; }
  h2 { font-size: 17px; margin: 0 0 4px; }
  p { margin: 0 0 12px; }
  .muted { color: var(--muted); }
  .small { font-size: 14px; }
  .wrap { max-width: 1080px; margin: 0 auto; padding: 0 20px; }

  /* Top bar */
  .topbar { background: var(--ink); color: #fff; position: sticky; top: 0; z-index: 5; }
  .topbar .wrap { display: flex; align-items: center; gap: 8px 24px; flex-wrap: wrap; min-height: 60px; padding-top: 8px; padding-bottom: 8px; }
  .brand { display: flex; align-items: center; gap: 10px; font-weight: 700; letter-spacing: -.01em; color: #fff; }
  .brand:hover { text-decoration: none; }
  .brand-mark { width: 32px; height: 32px; border-radius: 9px; background: var(--accent); color: var(--ink); display: grid; place-items: center; }
  .brand small { display: block; font-weight: 500; font-size: 12px; color: #9aa7bd; letter-spacing: .02em; }
  .nav { display: flex; gap: 4px; margin-right: auto; }
  .nav a { color: #c7d0e0; padding: 8px 12px; border-radius: 8px; font-weight: 600; font-size: 15px; }
  .nav a:hover { background: rgba(255, 255, 255, .08); color: #fff; text-decoration: none; }
  .nav a.active { background: rgba(255, 255, 255, .14); color: #fff; }
  .who { display: flex; align-items: center; gap: 10px; font-size: 14px; color: #e5eaf3; }
  .who form { margin: 0; }

  /* Page frame */
  main.wrap { padding-top: 32px; padding-bottom: 56px; }
  .page-head { margin-bottom: 24px; }
  .page-head p { margin: 6px 0 0; color: var(--muted); }
  .back { display: inline-block; margin-bottom: 10px; font-size: 14px; }
  .card { background: var(--card); border: 1px solid var(--line); border-radius: var(--radius); box-shadow: var(--shadow); padding: 24px; margin-bottom: 20px; }
  .card.flush { padding: 0; overflow: hidden; }
  .card-head { padding: 18px 24px; border-bottom: 1px solid var(--line); display: flex; align-items: baseline; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
  .card-head h2 { margin: 0; }
  .grid-2 { display: grid; grid-template-columns: 3fr 2fr; gap: 20px; align-items: stretch; }
  .grid-2 .card { margin-bottom: 20px; }

  /* Buttons and fields */
  button, .btn {
    font: inherit; font-weight: 600; cursor: pointer; border-radius: 9px; padding: 10px 16px;
    border: 1px solid var(--brand); background: var(--brand); color: #fff; transition: background .12s, border-color .12s;
  }
  button:hover, .btn:hover { background: var(--brand-dark); border-color: var(--brand-dark); }
  button.secondary { background: #fff; color: var(--ink); border-color: #cbd3df; }
  button.secondary:hover { background: #f5f7fa; border-color: #aab4c4; }
  button.danger { background: #fff; color: var(--bad); border-color: #e7b3ad; }
  button.danger:hover { background: var(--bad-bg); border-color: var(--bad); }
  button.ghost { background: transparent; color: #e5eaf3; border-color: rgba(255, 255, 255, .28); padding: 6px 12px; font-size: 14px; }
  button.ghost:hover { background: rgba(255, 255, 255, .1); border-color: rgba(255, 255, 255, .5); }
  button.small { padding: 7px 12px; font-size: 14px; }
  label { display: block; font-weight: 600; font-size: 14px; margin: 0 0 6px; }
  input, select {
    font: inherit; color: var(--ink); background: #fff; border: 1px solid #cbd3df; border-radius: 9px; padding: 10px 12px;
  }
  input:focus, select:focus, button:focus-visible, a:focus-visible { outline: 3px solid rgba(30, 64, 175, .3); outline-offset: 1px; border-color: var(--brand); }
  .field { margin-bottom: 16px; }
  .field input { width: 100%; }
  .inline { display: inline; }
  .row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
  .hint + .row { margin-top: 14px; }
  a.btn { display: inline-block; }
  a.btn:hover { text-decoration: none; }

  /* Messages */
  .flash { padding: 12px 16px; margin: 0 0 20px; border-radius: 10px; border: 1px solid; font-weight: 500; }
  .flash.error { background: var(--bad-bg); border-color: #efc1bb; color: #7a1a12; }
  .flash.ok { background: var(--ok-bg); border-color: #b7e0c4; color: #0f5a2b; }
  .notice { background: var(--warn-bg); border: 1px solid #f1d58a; color: #5f3f00; border-radius: var(--radius); padding: 18px 24px; margin-bottom: 20px; display: flex; gap: 16px; align-items: center; justify-content: space-between; flex-wrap: wrap; }
  .notice p { margin: 0; }
  .notice strong { display: block; font-size: 17px; color: var(--ink); }
  .empty { text-align: center; padding: 40px 24px; color: var(--muted); }
  .empty strong { display: block; color: var(--ink); font-size: 17px; margin-bottom: 4px; }

  /* Pills */
  .pill { display: inline-flex; align-items: center; gap: 6px; padding: 3px 10px; border-radius: 999px; font-size: 13px; font-weight: 700; white-space: nowrap; }
  .dot { width: 7px; height: 7px; border-radius: 50%; background: currentColor; }
  .pill.ok, .pill.live { background: var(--ok-bg); color: var(--ok); }
  .pill.bad { background: var(--bad-bg); color: var(--bad); }
  .pill.pending { background: var(--warn-bg); color: var(--warn); }
  .pill.replaced, .pill.undone, .pill.staff { background: var(--quiet-bg); color: var(--quiet); }
  .pill.bronze { background: #f6e3d2; color: #8a4513; }
  .pill.silver { background: #e6eaf0; color: #46536a; }
  .pill.gold { background: #fdeeb5; color: #7a5600; }

  /* Tables */
  .table-scroll { overflow-x: auto; }
  table { border-collapse: collapse; width: 100%; }
  th { text-align: left; font-size: 12px; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); font-weight: 700; padding: 12px 24px; background: #f8fafc; border-bottom: 1px solid var(--line); white-space: nowrap; }
  td { padding: 14px 24px; border-bottom: 1px solid var(--line); vertical-align: middle; }
  tbody tr:last-child td { border-bottom: 0; }
  tbody tr:hover td { background: #fafbfd; }
  .num { text-align: right; font-variant-numeric: tabular-nums; }
  .code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 14px; font-weight: 600; white-space: nowrap; }
  .price { font-weight: 700; font-size: 17px; white-space: nowrap; }
  .sub { display: block; color: var(--muted); font-size: 14px; font-weight: 400; }

  /* Price lookup */
  .level-strip { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; color: var(--muted); margin-top: 8px; }
  .searchbar { display: flex; gap: 10px; }
  .searchbar input { flex: 1; min-width: 0; font-size: 18px; padding: 14px 16px; }
  .searchbar button { padding: 14px 24px; font-size: 17px; }
  .suggest-wrap { position: relative; flex: 1; min-width: 0; display: flex; }
  .suggest { position: absolute; top: calc(100% + 6px); left: 0; right: 0; z-index: 4; margin: 0; padding: 6px; list-style: none; background: var(--card); border: 1px solid var(--line); border-radius: var(--radius); box-shadow: 0 12px 32px rgba(15, 23, 42, .16); }
  .suggest li { display: flex; gap: 14px; align-items: baseline; padding: 10px 12px; border-radius: 8px; cursor: pointer; }
  .suggest li:hover, .suggest li.active { background: var(--brand-soft); }
  .suggest li .muted { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .hint { margin: 10px 0 0; color: var(--muted); font-size: 14px; }

  /* Upload */
  .drop { border: 2px dashed #c3ccda; border-radius: 10px; background: #f8fafc; padding: 20px; margin: 14px 0 16px; }
  .drop input { border: 0; padding: 0; background: transparent; width: 100%; }
  input[type=file]::file-selector-button { font: inherit; font-weight: 600; margin-right: 12px; padding: 8px 14px; border-radius: 8px; border: 1px solid #cbd3df; background: #fff; color: var(--ink); cursor: pointer; }
  .stats { display: grid; grid-template-columns: repeat(5, 1fr); gap: 12px; margin-bottom: 20px; }
  .stat { background: var(--card); border: 1px solid var(--line); border-radius: var(--radius); box-shadow: var(--shadow); padding: 16px 18px; }
  .stat strong { display: block; font-size: 30px; line-height: 1.1; letter-spacing: -.02em; }
  .stat span { color: var(--muted); font-size: 14px; }
  .stat.alert { border-color: #efc1bb; background: #fff8f7; }
  .stat.alert strong { color: var(--bad); }
  .facts { margin: 12px 0 16px; }
  .facts div { display: flex; justify-content: space-between; gap: 12px; padding: 7px 0; border-bottom: 1px solid var(--line); font-size: 15px; }
  .facts div:last-child { border-bottom: 0; }
  .facts span { color: var(--muted); }
  .modes { border: 0; padding: 0; margin: 0 0 16px; }
  .modes legend { font-weight: 600; font-size: 14px; padding: 0; margin-bottom: 8px; }
  .modes label { display: flex; gap: 10px; align-items: flex-start; font-weight: 400; padding: 10px 12px; border: 1px solid var(--line); border-radius: 9px; margin-bottom: 8px; cursor: pointer; }
  .modes label:has(input:checked) { border-color: var(--brand); background: var(--brand-soft); }
  .modes input { margin-top: 4px; }
  .modes strong { display: block; }

  /* Upload preview */
  .points { margin: 14px 0 0; padding-left: 20px; color: var(--muted); font-size: 15px; }
  .points li { margin-bottom: 4px; }
  .warn-box { background: var(--warn-bg); border: 1px solid #f1d58a; color: #5f3f00; border-radius: 10px; padding: 14px 16px; margin-top: 16px; }
  .warn-box strong { display: block; color: var(--ink); }
  .warn-box .points { color: inherit; margin: 8px 0 10px; }
  .tally { margin: 0; padding: 12px 24px; background: #f8fafc; border-bottom: 1px solid var(--line); font-size: 15px; }
  .check { display: flex; gap: 10px; align-items: center; margin: 12px 0 0; font-size: 16px; color: var(--ink); cursor: pointer; }
  .check input { width: 20px; height: 20px; flex: none; }
  form .hint { margin-top: 14px; }
  summary.card-head { cursor: pointer; list-style: none; }
  summary.card-head::-webkit-details-marker { display: none; }
  details:not([open]) summary.card-head { border-bottom: 0; }
  .toggle { color: var(--brand); font-weight: 600; font-size: 14px; margin-left: auto; }
  details[open] .when-closed, details:not([open]) .when-open { display: none; }
  .flagged td { background: #fffaf0; }
  .fix { display: flex; gap: 16px; align-items: center; justify-content: space-between; flex-wrap: wrap; padding: 14px 24px; background: #f8fafc; border-bottom: 1px solid var(--line); }
  .fix p { margin: 0; color: var(--muted); font-size: 15px; }
  .btn.secondary { background: #fff; color: var(--ink); border-color: #cbd3df; }
  .btn.secondary:hover { background: #f5f7fa; border-color: #aab4c4; }
  .up { color: var(--bad); font-weight: 600; }
  .down { color: var(--ok); font-weight: 600; }

  /* Login */
  body.auth { min-height: 100vh; display: grid; place-items: center; padding: 24px; background: linear-gradient(160deg, #0f172a 0%, #1e3a8a 100%); }
  .auth-box { width: 100%; max-width: 400px; }
  .auth-box .brand { justify-content: center; margin-bottom: 20px; font-size: 18px; }
  .auth-box .card { padding: 28px; margin: 0; }
  .auth-box h1 { font-size: 22px; margin-bottom: 4px; }
  .auth-box button { width: 100%; padding: 12px; margin-top: 4px; }
  .auth-foot { text-align: center; color: #b8c3d9; font-size: 13px; margin-top: 16px; }

  @media (max-width: 760px) {
    .grid-2 { grid-template-columns: 1fr; gap: 0; }
    .stats { grid-template-columns: repeat(2, 1fr); }
    .searchbar { flex-direction: column; }
    th, td { padding-left: 14px; padding-right: 14px; }
    th { white-space: normal; }
    .card-head { padding-left: 16px; padding-right: 16px; }
    .card { padding: 18px; }
    h1 { font-size: 24px; }
  }
`;
