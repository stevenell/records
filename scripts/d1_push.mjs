/**
 * Upsert src/data/records.json into D1, updating enrichment fields only.
 * Favorite flags (fav_emily / fav_steven) are PRESERVED on existing rows.
 * Use this to apply the output of any JSON-based enrichment script to D1.
 *
 *   node scripts/d1_push.mjs            # into local D1
 *   node scripts/d1_push.mjs --remote   # into production D1
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { openD1 } from './lib/d1.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(__dirname, '../src/data/records.json');

const slug = (s) =>
  String(s ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
const recordId = (artist, album) =>
  `${slug(`${artist} ${album}`)}-${crypto
    .createHash('sha1')
    .update(`${artist}|${album}`)
    .digest('hex')
    .slice(0, 8)}`;

const records = JSON.parse(fs.readFileSync(SRC, 'utf8'));
const db = await openD1();
console.log(`Pushing ${records.length} records → ${db.remote ? 'REMOTE' : 'local'} D1…`);

const SQL = `
INSERT INTO records
  (id, artist, album, fav_emily, fav_steven, genre, genres, year, release_date,
   purchased, anecdote, where_bought, artwork, artwork_remote, preview_url, sort_order)
VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
ON CONFLICT(id) DO UPDATE SET
  artist=excluded.artist, album=excluded.album, genre=excluded.genre,
  genres=excluded.genres, year=excluded.year, release_date=excluded.release_date,
  purchased=excluded.purchased, anecdote=excluded.anecdote,
  where_bought=excluded.where_bought, artwork=excluded.artwork,
  artwork_remote=excluded.artwork_remote, preview_url=excluded.preview_url,
  updated_at=datetime('now')`;

let n = 0;
for (let i = 0; i < records.length; i++) {
  const r = records[i];
  const id = r.id || recordId(r.artist, r.album);
  await db.run(SQL, [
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
    i,
  ]);
  n++;
}
await db.dispose();
console.log(`Upserted ${n} records (favorite flags preserved).`);
