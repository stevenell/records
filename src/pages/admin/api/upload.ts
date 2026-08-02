import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { updateRecord } from '../../../lib/db';
import { whoami } from '../../../lib/auth';

export const prerender = false;

const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), {
    status,
    headers: { 'content-type': 'application/json' },
  });

/** Manual cover upload (e.g. a phone photo). multipart: id, file. */
export const POST: APIRoute = async ({ request }) => {
  if (!whoami(request)) return json({ error: 'forbidden' }, 403);
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return json({ error: 'expected multipart form' }, 400);
  }
  const id = String(form.get('id') || '');
  const file = form.get('file');
  if (!id) return json({ error: 'missing id' }, 400);
  if (!(file instanceof File)) return json({ error: 'missing file' }, 400);

  const type = file.type || 'image/jpeg';
  const ext = type.includes('png') ? 'png' : type.includes('webp') ? 'webp' : 'jpg';
  const key = `records/${id}.${ext}`;
  try {
    await env.COVERS.put(key, await file.arrayBuffer(), {
      httpMetadata: { contentType: type },
    });
    const artwork = `/cover/${key}?v=${Date.now()}`;
    await updateRecord(env.DB, id, { artwork });
    return json({ ok: true, artwork });
  } catch (e: any) {
    return json({ error: String(e?.message || e) }, 500);
  }
};
