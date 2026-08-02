import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import {
  setFavorite,
  updateRecord,
  insertRecord,
  deleteRecord,
  getRecord,
} from '../../../lib/db';
import { whoami } from '../../../lib/auth';
import { fetchRecordCover } from '../../../lib/covers';

export const prerender = false;

const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), {
    status,
    headers: { 'content-type': 'application/json' },
  });

export const POST: APIRoute = async ({ request }) => {
  const who = whoami(request);
  if (!who) return json({ error: 'forbidden' }, 403);
  let body: any;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'invalid JSON' }, 400);
  }
  const DB = env.DB;
  const op = body?.op;

  try {
    if (op === 'favorite') {
      if (!body.id) return json({ error: 'missing id' }, 400);
      const person =
        body.person === 'emily' || body.person === 'steven'
          ? body.person
          : who.person;
      await setFavorite(DB, body.id, person, !!body.value);
      return json({ ok: true, id: body.id, person, value: !!body.value, by: who.name });
    }

    if (op === 'update') {
      if (!body.id) return json({ error: 'missing id' }, 400);
      await updateRecord(DB, body.id, body.patch || {});
      return json({ ok: true, record: await getRecord(DB, body.id) });
    }

    if (op === 'create') {
      const r = body.record || {};
      if (!r.artist || !r.album)
        return json({ error: 'artist and album required' }, 400);
      const id = await insertRecord(DB, r);
      // Best-effort cover auto-fetch → R2.
      let coverFound = false;
      try {
        const cover = await fetchRecordCover(r.artist, r.album);
        if (cover) {
          const key = `records/${id}.jpg`;
          await env.COVERS.put(key, cover.buf, {
            httpMetadata: { contentType: cover.contentType },
          });
          await updateRecord(DB, id, { artwork: `/cover/${key}?v=${Date.now()}` });
          coverFound = true;
        }
      } catch {
        /* cover is best-effort */
      }
      return json({ ok: true, coverFound, record: await getRecord(DB, id) });
    }

    if (op === 'delete') {
      if (!body.id) return json({ error: 'missing id' }, 400);
      await deleteRecord(DB, body.id);
      return json({ ok: true, id: body.id });
    }

    return json({ error: 'unknown op' }, 400);
  } catch (e: any) {
    return json({ error: String(e?.message || e) }, 500);
  }
};
