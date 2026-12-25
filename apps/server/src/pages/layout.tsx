import type { Child } from 'hono/jsx';

import { NEUTRAL_THEME, type AppTheme } from './themes.js';

const STYLE = `
/* Neutral: dc-auth on its own (account, admin, sign-in without an app). */
:root {
  color-scheme: light dark;
  --bg: #f2f4f5; --panel: #ffffff; --ink: #15191c; --muted: #57636a;
  --line: #d3d9dc; --field-line: #9aa6ac;
  --accent: #15191c; --accent-ink: #ffffff; --link: #15191c; --focus: #15191c;
  --ok: #2c6e3f; --warn: #b3261e;
  --radius: 6px;
  --font: system-ui, -apple-system, "Segoe UI", sans-serif;
  --font-display: var(--font);
  font: 16px/1.5 var(--font);
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #0c0e10; --panel: #14181b; --ink: #e7ebed; --muted: #9aa4aa;
    --line: #262c31; --field-line: #3d454b;
    --accent: #e7ebed; --accent-ink: #0c0e10; --link: #e7ebed; --focus: #e7ebed;
    --ok: #6fcf8a; --warn: #ff7b72;
  }
}
/* Dreadcast Simulator: its canvas, surfaces and cyan, light or dark. */
:root[data-app="simulator"] {
  --bg: #edf4f5; --panel: #ffffff; --ink: #102126; --muted: #506970;
  --line: #c6d6da; --field-line: #91adb4;
  --accent: #007084; --accent-ink: #ffffff; --link: #00687c; --focus: #005f74;
  --ok: #087a52; --warn: #bf3040;
  --radius: 4px;
  --font-display: "Chakra Petch", "Segoe UI", sans-serif;
}
@media (prefers-color-scheme: dark) {
  :root[data-app="simulator"] {
    --bg: #080b0d; --panel: #0d1216; --ink: #ecf8fa; --muted: #93a8b1;
    --line: #1e2b33; --field-line: #2e414b;
    --accent: #20c9e8; --accent-ink: #080b0d; --link: #53e4fc; --focus: #8eeeff;
    --ok: #36d796; --warn: #ff6b75;
  }
}
/* KNX: black lacquer, ivory and gold, square corners; dark only. */
:root[data-app="knx"] {
  color-scheme: dark;
  --bg: #0d0d10; --panel: #131317; --ink: #ecebe6; --muted: #a5a39c;
  --line: #26262c; --field-line: #3a3a43;
  --accent: #ecebe6; --accent-ink: #0d0d10; --link: #d6c29a; --focus: #d6c29a;
  --ok: #3ddc84; --warn: #ff6b74;
  --radius: 0;
  --font: "Hanken Grotesk Variable", "Hanken Grotesk", system-ui, sans-serif;
}
/* DC DeepDive: its dark console panels and violet action; dark only. */
:root[data-app="deepdive"] {
  color-scheme: dark;
  --bg: #101317; --panel: #161a20; --ink: #e4e8ed; --muted: #9aa5b1;
  --line: #252b33; --field-line: #6b7785;
  --accent: #7c5ce0; --accent-ink: #ffffff; --link: #b9a2ff; --focus: #b9a2ff;
  --ok: #5fdc9f; --warn: #ff8f8f;
  --radius: 6px;
  --font: "Inter Variable", "Inter", "Segoe UI", system-ui, sans-serif;
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--ink); }
header { display: flex; justify-content: space-between; align-items: center;
  gap: 1rem; padding: .75rem 1.25rem; border-bottom: 1px solid var(--line); }
header strong { letter-spacing: .04em; }
header nav { display: flex; gap: 1rem; align-items: baseline; }
header nav form { display: flex; margin: 0; }
main { max-width: 46rem; margin: 2rem auto; padding: 0 1.25rem; }
main.narrow { max-width: 24rem; }
h1, h2 { font-family: var(--font-display); }
h1 { font-size: 1.5rem; margin: 0 0 1rem; }
h2 { font-size: 1.15rem; margin: 2rem 0 .75rem; }
p.lead { color: var(--muted); margin-top: -.5rem; }
p.lead strong { color: var(--ink); }
form.stack { display: grid; gap: .9rem; }
label { display: grid; gap: .3rem; font-weight: 600; font-size: .95rem; }
input { font: inherit; padding: .55rem .65rem; border: 1px solid var(--field-line);
  border-radius: var(--radius); background: var(--panel); color: var(--ink); }
input:focus-visible, button:focus-visible, a:focus-visible {
  outline: 2px solid var(--focus); outline-offset: 2px; }
button { font: inherit; font-weight: 600; padding: .55rem .9rem;
  border-radius: var(--radius); border: 1px solid var(--accent);
  background: var(--accent); color: var(--accent-ink); cursor: pointer; }
button.quiet { background: transparent; color: var(--ink); border-color: var(--field-line); }
button.link { background: none; border: none; color: var(--link); padding: 0;
  font-weight: 500; text-decoration: underline; }
a { color: var(--link); }
.notice { padding: .75rem 1rem; border-radius: var(--radius); border: 1px solid var(--line);
  background: var(--panel); margin-bottom: 1rem; }
.notice.error { border-color: var(--warn); color: var(--warn); }
.notice.ok { border-color: var(--ok); }
.secret { font: 1.1rem ui-monospace, SFMono-Regular, Consolas, monospace;
  user-select: all; padding: .1rem .35rem; border: 1px dashed var(--field-line); }
table { width: 100%; border-collapse: collapse; font-size: .95rem; }
th, td { text-align: left; padding: .5rem .4rem; border-bottom: 1px solid var(--line);
  vertical-align: middle; }
th { color: var(--muted); font-weight: 600; }
td.actions { display: flex; gap: .4rem; flex-wrap: wrap; justify-content: flex-end; }
td.actions form { display: inline; }
.muted { color: var(--muted); }
.row { display: flex; gap: .75rem; align-items: end; flex-wrap: wrap; }
.row label { flex: 1 1 10rem; }
`;

export interface SignedInUser {
  readonly id: string;
  readonly name: string;
  readonly username: string;
  readonly isAdmin: boolean;
}

export const Layout = ({
  title,
  user,
  narrow = false,
  theme = NEUTRAL_THEME,
  children,
}: {
  title: string;
  user?: SignedInUser | null;
  narrow?: boolean;
  /** Colours of the app the visitor came from. */
  theme?: AppTheme;
  children: Child;
}) => (
  <html lang="fr" data-app={theme.id}>
    <head>
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <meta name="robots" content="noindex" />
      <title>{`${title} · Identité Dreadcast`}</title>
      {/* Raw: JSX would escape the quotes of the font names. */}
      <style dangerouslySetInnerHTML={{ __html: STYLE }} />
    </head>
    <body>
      <header>
        <strong>Identité Dreadcast</strong>
        {user ? (
          <nav>
            <a href="/compte">Mon compte</a>
            {user.isAdmin ? <a href="/admin">Comptes</a> : null}
            <form method="post" action="/deconnexion">
              <button type="submit" class="link">
                Se déconnecter
              </button>
            </form>
          </nav>
        ) : null}
      </header>
      <main class={narrow ? 'narrow' : undefined}>{children}</main>
    </body>
  </html>
);

export const Notice = ({
  kind,
  children,
}: {
  kind: 'error' | 'ok' | 'info';
  children: Child;
}) => (
  <div class={`notice ${kind === 'info' ? '' : kind}`} role="status">
    {children}
  </div>
);
