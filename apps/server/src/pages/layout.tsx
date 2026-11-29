import type { Child } from 'hono/jsx';

const STYLE = `
:root {
  color-scheme: light dark;
  --bg: #f4f2ee; --panel: #ffffff; --ink: #1d1b19; --muted: #6b655e;
  --line: #d9d4cc; --accent: #8a2c1d; --accent-ink: #ffffff;
  --ok: #2f6b3a; --warn: #8a2c1d;
  font: 16px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #161412; --panel: #201d1a; --ink: #ece7e0; --muted: #a39b91;
    --line: #3a352f; --accent: #d0644f; --accent-ink: #161412;
    --ok: #7cc28a; --warn: #e48a76;
  }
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
h1 { font-size: 1.5rem; margin: 0 0 1rem; }
h2 { font-size: 1.15rem; margin: 2rem 0 .75rem; }
p.lead { color: var(--muted); margin-top: -.5rem; }
form.stack { display: grid; gap: .9rem; }
label { display: grid; gap: .3rem; font-weight: 600; font-size: .95rem; }
input { font: inherit; padding: .55rem .65rem; border: 1px solid var(--line);
  border-radius: 6px; background: var(--panel); color: var(--ink); }
input:focus-visible, button:focus-visible, a:focus-visible {
  outline: 2px solid var(--accent); outline-offset: 2px; }
button { font: inherit; font-weight: 600; padding: .55rem .9rem; border-radius: 6px;
  border: 1px solid var(--accent); background: var(--accent); color: var(--accent-ink);
  cursor: pointer; }
button.quiet { background: transparent; color: var(--ink); border-color: var(--line); }
button.link { background: none; border: none; color: var(--accent); padding: 0;
  font-weight: 500; text-decoration: underline; }
a { color: var(--accent); }
.notice { padding: .75rem 1rem; border-radius: 6px; border: 1px solid var(--line);
  background: var(--panel); margin-bottom: 1rem; }
.notice.error { border-color: var(--warn); color: var(--warn); }
.notice.ok { border-color: var(--ok); }
.secret { font: 1.1rem ui-monospace, SFMono-Regular, Consolas, monospace;
  user-select: all; padding: .1rem .35rem; border: 1px dashed var(--line); }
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
  children,
}: {
  title: string;
  user?: SignedInUser | null;
  narrow?: boolean;
  children: Child;
}) => (
  <html lang="fr">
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
