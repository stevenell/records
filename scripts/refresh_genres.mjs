/**
 * Refresh genres from Deezer, overwriting spreadsheet genres when Deezer
 * returns a genre for a confident album match.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RECORDS = path.resolve(__dirname, '../src/data/records.json');
const DELAY_MS = 180;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function norm(s) {
  return String(s ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function score(artist, album, resultArtist, resultAlbum) {
  const na = norm(artist);
  const nal = norm(album);
  const ra = norm(resultArtist);
  const ral = norm(resultAlbum);
  if (!na || !nal || !ra || !ral) return -1;
  let s = 0;
  if (ra === na) s += 100;
  else if (ra.includes(na) || na.includes(ra)) s += 60;
  else return -1;
  if (ral === nal) s += 100;
  else if (ral.includes(nal) || nal.includes(ral)) s += 60;
  else {
    const at = new Set(nal.split(' ').filter(Boolean));
    const bt = new Set(ral.split(' ').filter(Boolean));
    let overlap = 0;
    for (const t of at) if (bt.has(t)) overlap++;
    if (overlap === 0) return -1;
    s += Math.round((overlap / Math.max(at.size, bt.size)) * 40);
  }
  return s;
}

async function deezerGenre(artist, album) {
  const q = encodeURIComponent(`artist:"${artist}" album:"${album}"`);
  const url = `https://api.deezer.com/search/album?q=${q}&limit=5`;
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'DustAndStarsRecords/1.0',
      Accept: 'application/json',
    },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  let best = null;
  let bestScore = -1;
  for (const a of data.data || []) {
    const s = score(artist, album, a.artist?.name, a.title);
    if (s > bestScore) {
      bestScore = s;
      best = a;
    }
  }
  if (!best || bestScore < 120) return null;

  // Album search often lacks genre; fetch album details.
  const detailRes = await fetch(`https://api.deezer.com/album/${best.id}`, {
    headers: {
      'User-Agent': 'DustAndStarsRecords/1.0',
      Accept: 'application/json',
    },
  });
  if (!detailRes.ok) return best.genres?.data?.[0]?.name || null;
  const detail = await detailRes.json();
  return detail.genres?.data?.[0]?.name || null;
}

async function main() {
  const records = JSON.parse(fs.readFileSync(RECORDS, 'utf8'));
  let updated = 0;
  let kept = 0;
  let none = 0;

  for (let i = 0; i < records.length; i++) {
    const rec = records[i];
    if (!rec.artist || !rec.album) continue;
    try {
      const genre = await deezerGenre(rec.artist, rec.album);
      await sleep(DELAY_MS);
      if (genre) {
        if (rec.genre !== genre) {
          rec.genre = genre;
          updated++;
        } else {
          kept++;
        }
      } else {
        none++;
      }
    } catch (err) {
      console.warn(`FAIL ${rec.artist} — ${rec.album}: ${err.message}`);
      none++;
      await sleep(500);
    }

    if ((i + 1) % 20 === 0 || i + 1 === records.length) {
      console.log(
        `Progress ${i + 1}/${records.length} (updated ${updated}, same ${kept}, no-match ${none})`
      );
    }
  }

  fs.writeFileSync(RECORDS, JSON.stringify(records, null, 2) + '\n', 'utf8');
  console.log(`\nDone. Overwrote/set genre on ${updated} records.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
