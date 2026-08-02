/**
 * D1 access for Node maintenance scripts.
 *
 *   import { openD1 } from './lib/d1.mjs';
 *   const db = await openD1();          // local dev D1 (.wrangler/state)
 *   const db = await openD1('--remote') // production D1 via HTTP API
 *   const rows = await db.all('SELECT * FROM records');
 *   await db.run('UPDATE records SET year=? WHERE id=?', [1998, id]);
 *   await db.dispose();
 *
 * Remote mode needs these in .env:
 *   CF_ACCOUNT_ID, CF_D1_DATABASE_ID, CF_API_TOKEN   (token with D1 edit)
 */
export async function openD1(mode) {
  const remote =
    mode === '--remote' ||
    process.argv.includes('--remote') ||
    process.env.D1_REMOTE === '1';

  if (remote) {
    const acct = process.env.CF_ACCOUNT_ID;
    const dbId = process.env.CF_D1_DATABASE_ID;
    const token = process.env.CF_API_TOKEN;
    if (!acct || !dbId || !token) {
      throw new Error(
        'Remote D1 needs CF_ACCOUNT_ID, CF_D1_DATABASE_ID, CF_API_TOKEN in .env'
      );
    }
    const url = `https://api.cloudflare.com/client/v4/accounts/${acct}/d1/database/${dbId}/query`;
    const query = async (sql, params = []) => {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ sql, params }),
      });
      const data = await res.json();
      if (!data.success) {
        throw new Error(JSON.stringify(data.errors || data));
      }
      return data.result?.[0]?.results || [];
    };
    return {
      remote: true,
      all: query,
      run: query,
      dispose: async () => {},
    };
  }

  const { getPlatformProxy } = await import('wrangler');
  const proxy = await getPlatformProxy();
  const DB = proxy.env.DB;
  return {
    remote: false,
    all: async (sql, params = []) => {
      const { results } = await DB.prepare(sql)
        .bind(...params)
        .all();
      return results || [];
    },
    run: async (sql, params = []) =>
      DB.prepare(sql)
        .bind(...params)
        .run(),
    dispose: async () => proxy.dispose(),
  };
}
