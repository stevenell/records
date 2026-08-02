/**
 * D1 data-access layer for records. Row columns are snake_case; the app-facing
 * shape mirrors the original records.json (plus id / favEmily / favSteven).
 */

export interface RecordRow {
  id: string;
  artist: string;
  album: string;
  fav_emily: number;
  fav_steven: number;
  genre: string | null;
  genres: string;
  year: number | null;
  release_date: string | null;
  purchased: string | null;
  anecdote: string | null;
  where_bought: string | null;
  artwork: string | null;
  artwork_remote: string | null;
  preview_url: string | null;
  sort_order: number | null;
}

const parseArr = (s: string | null): string[] => {
  if (!s) return [];
  try {
    const v = JSON.parse(s);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};

const slug = (s: string) =>
  String(s ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);

/** Stable id derived from artist+album (matches the seed script). */
export async function recordId(artist: string, album: string): Promise<string> {
  const data = new TextEncoder().encode(`${artist}|${album}`);
  const digest = await crypto.subtle.digest('SHA-1', data);
  const hex = [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 8);
  return `${slug(`${artist} ${album}`)}-${hex}`;
}

export function rowToRecord(r: RecordRow) {
  return {
    id: r.id,
    artist: r.artist,
    album: r.album,
    favEmily: !!r.fav_emily,
    favSteven: !!r.fav_steven,
    genre: r.genre,
    genres: parseArr(r.genres),
    year: r.year,
    releaseDate: r.release_date,
    purchased: r.purchased,
    anecdote: r.anecdote,
    where: r.where_bought,
    artwork: r.artwork,
    artworkRemote: r.artwork_remote,
    previewUrl: r.preview_url,
  };
}

export type Record_ = ReturnType<typeof rowToRecord>;

export async function getAllRecords(DB: D1Database): Promise<Record_[]> {
  const { results } = await DB.prepare(
    'SELECT * FROM records ORDER BY sort_order ASC, artist ASC, album ASC'
  ).all<RecordRow>();
  return (results || []).map(rowToRecord);
}

export async function getRecord(
  DB: D1Database,
  id: string
): Promise<Record_ | null> {
  const row = await DB.prepare('SELECT * FROM records WHERE id = ?')
    .bind(id)
    .first<RecordRow>();
  return row ? rowToRecord(row) : null;
}

/** Set a person's favorite flag. person = 'emily' | 'steven'. */
export async function setFavorite(
  DB: D1Database,
  id: string,
  person: 'emily' | 'steven',
  value: boolean
) {
  const col = person === 'emily' ? 'fav_emily' : 'fav_steven';
  await DB.prepare(
    `UPDATE records SET ${col} = ?, updated_at = datetime('now') WHERE id = ?`
  )
    .bind(value ? 1 : 0, id)
    .run();
}

const EDITABLE: Record<string, string> = {
  artist: 'artist',
  album: 'album',
  genre: 'genre',
  year: 'year',
  releaseDate: 'release_date',
  purchased: 'purchased',
  anecdote: 'anecdote',
  where: 'where_bought',
  artwork: 'artwork',
  artworkRemote: 'artwork_remote',
  previewUrl: 'preview_url',
};

export async function updateRecord(
  DB: D1Database,
  id: string,
  patch: Record<string, unknown>
) {
  const sets: string[] = [];
  const vals: unknown[] = [];
  for (const [k, v] of Object.entries(patch)) {
    if (EDITABLE[k]) {
      sets.push(`${EDITABLE[k]} = ?`);
      vals.push(v ?? null);
    } else if (k === 'genres') {
      sets.push('genres = ?');
      vals.push(JSON.stringify(Array.isArray(v) ? v : []));
    }
  }
  if (!sets.length) return;
  sets.push(`updated_at = datetime('now')`);
  vals.push(id);
  await DB.prepare(`UPDATE records SET ${sets.join(', ')} WHERE id = ?`)
    .bind(...vals)
    .run();
}

export async function insertRecord(DB: D1Database, r: Record<string, any>) {
  const id = r.id || (await recordId(r.artist, r.album));
  await DB.prepare(
    `INSERT OR REPLACE INTO records
       (id, artist, album, fav_emily, fav_steven, genre, genres, year,
        release_date, purchased, anecdote, where_bought, artwork,
        artwork_remote, preview_url, sort_order)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
  )
    .bind(
      id,
      r.artist,
      r.album,
      r.favEmily ? 1 : 0,
      r.favSteven ? 1 : 0,
      r.genre ?? null,
      JSON.stringify(r.genres ?? []),
      r.year ?? null,
      r.releaseDate ?? null,
      r.purchased ?? null,
      r.anecdote ?? null,
      r.where ?? null,
      r.artwork ?? null,
      r.artworkRemote ?? null,
      r.previewUrl ?? null,
      r.sortOrder ?? null
    )
    .run();
  return id;
}

export async function deleteRecord(DB: D1Database, id: string) {
  await DB.prepare('DELETE FROM records WHERE id = ?').bind(id).run();
}
