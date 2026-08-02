/**
 * Generate db/seed.sql (INSERT statements) from src/data/records.json.
 * Records have no stable id today, so we derive one from artist+album.
 *
 *   node scripts/seed_d1.mjs
 *
 * Then load it into D1:
 *   npx wrangler d1 execute dustandstars --local  --file db/schema.sql
 *   npx wrangler d1 execute dustandstars --local  --file db/seed.sql
 *   npx wrangler d1 execute dustandstars --remote --file db/schema.sql
 *   npx wrangler d1 execute dustandstars --remote --file db/seed.sql
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const records = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'src/data/records.json'), 'utf8')
);

const slug = (s) =>
  String(s ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);

export function recordId(artist, album) {
  const h = crypto
    .createHash('sha1')
    .update(`${artist}|${album}`)
    .digest('hex')
    .slice(0, 8);
  return `${slug(`${artist} ${album}`)}-${h}`;
}

const q = (v) => {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL';
  if (typeof v === 'boolean') return v ? '1' : '0';
  return `'${String(v).replace(/'/g, "''")}'`;
};
const json = (v) => q(JSON.stringify(Array.isArray(v) ? v : v ?? []));

const cols = [
  'id', 'artist', 'album', 'fav_emily', 'fav_steven', 'genre', 'genres',
  'year', 'release_date', 'purchased', 'anecdote', 'where_bought',
  'artwork', 'artwork_remote', 'preview_url', 'sort_order',
];

const rows = records.map((r, i) => {
  const vals = [
    q(recordId(r.artist, r.album)),
    q(r.artist),
    q(r.album),
    '0',
    '0',
    q(r.genre),
    json(r.genres),
    q(r.year),
    q(r.releaseDate),
    q(r.purchased),
    q(r.anecdote),
    q(r.where),
    q(r.artwork),
    q(r.artworkRemote),
    q(r.previewUrl),
    String(i),
  ];
  return `INSERT OR REPLACE INTO records (${cols.join(', ')}) VALUES (${vals.join(', ')});`;
});

// No BEGIN/COMMIT: remote D1 rejects explicit SQL transactions.
const out = ['PRAGMA foreign_keys=OFF;', ...rows, ''].join('\n');
fs.mkdirSync(path.join(ROOT, 'db'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'db/seed.sql'), out);
console.log(`Wrote db/seed.sql with ${rows.length} records.`);
