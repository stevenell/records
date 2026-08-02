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
