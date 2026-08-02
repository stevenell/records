/**
 * Identity from Cloudflare Access. In production the Access proxy injects the
 * verified header `Cf-Access-Authenticated-User-Email`. During `astro dev`
 * there is no proxy, so we fall back to a dev admin to keep the admin UI usable.
 *
 * Set EMILY_EMAIL / STEVEN_EMAIL as `vars` in wrangler.jsonc to map logins to a
 * person; otherwise a name-based heuristic is used.
 */
import { env } from 'cloudflare:workers';

export type Person = 'emily' | 'steven';

export interface Who {
  email: string | null;
  person: Person;
  name: string;
  isDev: boolean;
}

/**
 * What someone sees if they reach the admin without being one of the two
 * allowlisted people — reachable by following the site's "Manage collection"
 * link with a Google account that is not on the list.
 */
export function forbiddenPage(request: Request): Response {
  const email = request.headers.get('Cf-Access-Authenticated-User-Email');
  const who = email
    ? `You are signed in as <strong>${email.replace(/[<>&]/g, '')}</strong>, which is not on the list.`
    : 'You are not signed in.';
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>Not authorized</title>
<style>
  :root { color-scheme: dark; }
  body { margin:0; min-height:100vh; display:grid; place-items:center;
    font-family:system-ui,sans-serif; background:#14131a; color:#ece9f2; padding:24px; }
  .card { max-width:26rem; text-align:center; line-height:1.5; }
  h1 { font-size:1.2rem; margin:0 0 10px; }
  p { color:#a79fc0; margin:0 0 16px; font-size:0.95rem; }
  a { color:#9d8fd0; }
</style></head>
<body><div class="card">
  <h1>Not authorized</h1>
  <p>Editing this collection is limited to Emily and Steven. ${who}</p>
  <p><a href="/">← Back to the collection</a></p>
</div></body></html>`;
  return new Response(html, {
    status: 403,
    headers: { 'content-type': 'text/html; charset=utf-8' },
  });
}

/** Returns null when the caller has no allowlisted Access identity. */
export function whoami(request: Request): Who | null {
  const email = request.headers.get('Cf-Access-Authenticated-User-Email');
  const emily = ((env as any).EMILY_EMAIL || '').toLowerCase();
  const steven = ((env as any).STEVEN_EMAIL || '').toLowerCase();

  if (!email) {
    // A deployed request without the header never passed through Access, so
    // there is no identity to trust — deny rather than assume an admin.
    if (!import.meta.env.DEV) return null;
    return { email: null, person: 'steven', name: 'Local dev', isDev: true };
  }

  const e = email.toLowerCase();
  const allowed = [emily, steven].filter(Boolean);
  if (allowed.length && !allowed.includes(e)) return null;

  let person: Person = 'steven';
  if ((emily && e === emily) || (!emily && e.includes('emily'))) person = 'emily';
  else if ((steven && e === steven) || (!steven && e.includes('steven')))
    person = 'steven';
  return { email, person, name: person === 'emily' ? 'Emily' : 'Steven', isDev: false };
}
