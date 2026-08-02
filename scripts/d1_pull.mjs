/**
 * Export the D1 `records` table back to src/data/records.json (original shape).
 * Handy for offline analysis or as a backup snapshot.
 *
 *   node scripts/d1_pull.mjs            # from local D1
 *   node scripts/d1_pull.mjs --remote   # from production D1
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openD1 } from './lib/d1.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(__dirname, '../src/data/records.json');

const arr = (s) => {
  try {
    const v = JSON.parse(s);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};

const db = await openD1();
const rows = await db.all(
  'SELECT * FROM records ORDER BY sort_order ASC, artist ASC, album ASC'
);
await db.dispose();

const records = rows.map((r) => ({
  id: r.id,
  artist: r.artist,
  album: r.album,
  favEmily: !!r.fav_emily,
  favSteven: !!r.fav_steven,
  genre: r.genre,
  genres: arr(r.genres),
  year: r.year,
  releaseDate: r.release_date,
  purchased: r.purchased,
  anecdote: r.anecdote,
  where: r.where_bought,
  artwork: r.artwork,
  artworkRemote: r.artwork_remote,
  previewUrl: r.preview_url,
}));

fs.writeFileSync(OUT, JSON.stringify(records, null, 2));
console.log(`Wrote ${records.length} records → src/data/records.json`);
