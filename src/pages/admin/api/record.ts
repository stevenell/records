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
import { fetchRecordCover, fetchCoverFromUrls } from '../../../lib/covers';
import { searchAlbums, type AlbumMatch } from '../../../lib/search';

export const prerender = false;

const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), {
    status,
    headers: { 'content-type': 'application/json' },
  });

/** Stores artwork in R2 and points the record at it. Returns true if stored. */
async function storeCover(
  id: string,
  cover: { buf: ArrayBuffer; contentType: string } | null
): Promise<boolean> {
  if (!cover) return false;
  const key = `records/${id}.jpg`;
  await env.COVERS.put(key, cover.buf, {
    httpMetadata: { contentType: cover.contentType },
  });
  await updateRecord(env.DB, id, { artwork: `/cover/${key}?v=${Date.now()}` });
  return true;
}

/** The fields a chosen search result contributes to a record. */
function patchFromMatch(m: AlbumMatch) {
  const patch: Record<string, unknown> = {};
  if (m.artist) patch.artist = m.artist;
  if (m.album) patch.album = m.album;
  if (m.year) patch.year = m.year;
  if (m.releaseDate) patch.releaseDate = m.releaseDate;
  if (m.genre) patch.genre = m.genre;
  return patch;
}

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
        coverFound = await storeCover(id, await fetchRecordCover(r.artist, r.album));
      } catch {
        /* cover is best-effort */
      }
      return json({ ok: true, coverFound, record: await getRecord(DB, id) });
    }

    if (op === 'search') {
      const matches = await searchAlbums(String(body.query || ''));
      return json({ ok: true, matches });
    }

    // Add a record straight from a chosen search result, artwork included.
    if (op === 'createFromMatch') {
      const m: AlbumMatch = body.match;
      if (!m?.artist || !m?.album) return json({ error: 'match required' }, 400);
      const id = await insertRecord(DB, patchFromMatch(m));
      let coverFound = false;
      try {
        coverFound = await storeCover(id, await fetchCoverFromUrls(m.coverUrls || []));
      } catch {
        /* cover is best-effort */
      }
      return json({ ok: true, coverFound, record: await getRecord(DB, id) });
    }

    // Repoint an existing record at a different release: everything, or just art.
    if (op === 'applyMatch') {
      const m: AlbumMatch = body.match;
      if (!body.id) return json({ error: 'missing id' }, 400);
      if (!m) return json({ error: 'match required' }, 400);
      if (body.mode !== 'cover') {
        await updateRecord(DB, body.id, patchFromMatch(m));
      }
      let coverFound = false;
      try {
        coverFound = await storeCover(
          body.id,
          await fetchCoverFromUrls(m.coverUrls || [])
        );
      } catch {
        /* cover is best-effort */
      }
      return json({ ok: true, coverFound, record: await getRecord(DB, body.id) });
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
