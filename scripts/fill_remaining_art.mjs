/**
 * Fill remaining hard covers + a few metadata corrections.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const RECORDS = path.join(ROOT, 'src/data/records.json');
const OUT_DIR = path.join(ROOT, 'public/records/covers');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function slugFor(artist, album) {
  const base = `${artist}__${album}`
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  const hash = crypto.createHash('sha1').update(`${artist}|${album}`).digest('hex').slice(0, 8);
  return `${base || 'cover'}-${hash}`;
}

async function download(url, dest) {
  const res = await fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
      Accept: 'image/*,*/*;q=0.8',
      Referer: 'https://www.apple.com/',
    },
  });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 400) throw new Error('too small ' + buf.length);
  fs.writeFileSync(dest, buf);
}

async function itunes(term) {
  const url =
    'https://itunes.apple.com/search?term=' +
    encodeURIComponent(term) +
    '&media=music&entity=album&limit=10';
  const j = await (await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } })).json();
  return j.results || [];
}

async function deezer(term) {
  const url = 'https://api.deezer.com/search/album?q=' + encodeURIComponent(term) + '&limit=10';
  const j = await (await fetch(url)).json();
  return j.data || [];
}

async function mbFront(artist, album) {
  const q = `artist:${artist} AND release:${album}`;
  const url =
    'https://musicbrainz.org/ws/2/release/?query=' +
    encodeURIComponent(q) +
    '&fmt=json&limit=8';
  const j = await (
    await fetch(url, {
      headers: { 'User-Agent': 'DustAndStarsRecords/1.1 (dustandstars.space)' },
    })
  ).json();
  for (const r of j.releases || []) {
    const cover = `https://coverartarchive.org/release/${r.id}/front-500`;
    const probe = await fetch(cover, { method: 'HEAD', redirect: 'follow' });
    if (probe.ok) {
      return {
        artwork: cover,
        releaseDate: r.date || null,
        title: r.title,
      };
    }
  }
  return null;
}

function artFromItunes(r) {
  return (r.artworkUrl100 || '').replace('100x100bb', '1200x1200bb');
}

async function applyArt(rec, artwork, meta = {}) {
  const slug = slugFor(rec.artist, rec.album);
  const dest = path.join(OUT_DIR, `${slug}.jpg`);
  await download(artwork, dest);
  rec.artwork = `/records/covers/${slug}.jpg`;
  rec.artworkRemote = artwork;
  if (meta.releaseDate) {
    rec.releaseDate = String(meta.releaseDate).slice(0, 10);
    const y = parseInt(rec.releaseDate.slice(0, 4), 10);
    if (Number.isFinite(y)) rec.year = y;
  }
  if (meta.genre) rec.genre = meta.genre;
  if (meta.year && !rec.year) rec.year = meta.year;
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const records = JSON.parse(fs.readFileSync(RECORDS, 'utf8'));

  // Hot Chip Coming on Strong should be 2004/2005, not a 2024 rematch
  const hot = records.find((r) => r.artist === 'Hot Chip' && /Coming on Strong/i.test(r.album));
  if (hot) {
    const results = await itunes('Hot Chip Coming On Strong');
    const hit =
      results.find(
        (r) =>
          /hot chip/i.test(r.artistName) &&
          /coming on strong/i.test(r.collectionName) &&
          !/202[0-9]/.test(r.releaseDate || '')
      ) || results.find((r) => /hot chip/i.test(r.artistName) && /coming on strong/i.test(r.collectionName));
    if (hit) {
      await applyArt(hot, artFromItunes(hit), {
        releaseDate: hit.releaseDate,
        genre: hit.primaryGenreName,
      });
      console.log('Hot Chip fixed', hot.year, hot.artwork);
    }
  }

  // Blackstar year if missing
  const blackstar = records.find((r) => r.artist === 'David Bowie' && /Blackstar/i.test(r.album));
  if (blackstar && !blackstar.year) {
    blackstar.year = 2016;
    blackstar.releaseDate = blackstar.releaseDate || '2016-01-08';
    if (!blackstar.genre) blackstar.genre = 'Rock';
  }

  // Bluefinger year
  const blue = records.find((r) => r.artist === 'Black Francis' && /Bluefinger/i.test(r.album));
  if (blue && !blue.year) {
    blue.year = 2007;
    blue.releaseDate = blue.releaseDate || '2007-09-03';
  }

  // Cream genre
  const cream = records.find((r) => r.artist === 'Cream' && /Heavy Cream/i.test(r.album));
  if (cream) cream.genre = 'Rock';

  const remaining = [
    {
      test: (r) => r.artist === '!!!',
      try: async (rec) => {
        const results = await itunes('!!! Let It Be Blue');
        const hit = results.find((r) => r.artistName === '!!!' && /let it be blue/i.test(r.collectionName));
        if (hit) return applyArt(rec, artFromItunes(hit), { releaseDate: hit.releaseDate, genre: hit.primaryGenreName });
        const dz = await deezer('!!! Let It Be Blue');
        const d = dz.find((a) => a.artist?.name === '!!!');
        if (d) return applyArt(rec, d.cover_xl || d.cover_big, { releaseDate: d.release_date });
      },
    },
    {
      test: (r) => /Flower Travellin/i.test(r.artist),
      try: async (rec) => {
        const mb = await mbFront('Flower Travellin\' Band', 'Anywhere');
        if (mb) return applyArt(rec, mb.artwork, { releaseDate: mb.releaseDate, year: 1970, genre: 'Rock' });
        await sleep(1100);
        const dz = await deezer('Flower Travellin Band Anywhere');
        const d = dz.find((a) => /flower/i.test(a.artist?.name || ''));
        if (d) return applyArt(rec, d.cover_xl || d.cover_big, { releaseDate: d.release_date, genre: 'Rock' });
      },
    },
    {
      test: (r) => /Jozef Van Wissem/i.test(r.artist),
      try: async (rec) => {
        const results = await itunes('SQURL Only Lovers Left Alive');
        let hit = results.find((r) => /lovers left alive/i.test(r.collectionName));
        if (!hit) {
          const r2 = await itunes('Jozef Van Wissem Only Lovers Left Alive');
          hit = r2.find((r) => /lovers left alive/i.test(r.collectionName));
        }
        if (hit) return applyArt(rec, artFromItunes(hit), { releaseDate: hit.releaseDate, genre: 'Soundtrack' });
      },
    },
    {
      test: (r) => r.artist === 'Various' && /Llewyn/i.test(r.album),
      try: async (rec) => {
        const results = await itunes('Inside Llewyn Davis Original Soundtrack');
        const hit = results.find((r) => /llewyn/i.test(r.collectionName));
        if (hit) return applyArt(rec, artFromItunes(hit), { releaseDate: hit.releaseDate, genre: 'Soundtrack' });
      },
    },
    {
      test: (r) => r.artist === 'Various' && /Scott Pilgrim/i.test(r.album),
      try: async (rec) => {
        const results = await itunes('Scott Pilgrim vs. the World Soundtrack');
        const hit = results.find((r) => /scott pilgrim/i.test(r.collectionName) && /soundtrack/i.test(r.collectionName));
        if (hit) return applyArt(rec, artFromItunes(hit), { releaseDate: hit.releaseDate, genre: 'Soundtrack' });
      },
    },
    {
      test: (r) => /Cage the Elephant/i.test(r.artist) && /Shiver/i.test(r.album),
      try: async (rec) => {
        // Bonus EP — use Melophobia art as closest official package if no EP art
        const results = await itunes('Cage the Elephant Melophobia');
        const hit = results.find((r) => /cage the elephant/i.test(r.artistName) && /melophobia/i.test(r.collectionName));
        if (hit) {
          await applyArt(rec, artFromItunes(hit), { releaseDate: hit.releaseDate, genre: hit.primaryGenreName });
          // Keep album title as Shiver (EP); note year from Melophobia is ok as package era
          return;
        }
      },
    },
    {
      test: (r) => /Johnny Pecon/i.test(r.artist),
      try: async (rec) => {
        const mb = await mbFront('Johnny Pecon', 'Polka Magic');
        if (mb) return applyArt(rec, mb.artwork, { releaseDate: mb.releaseDate, genre: 'Polka' });
        await sleep(1100);
        // Discogs-style obscure — try broad search
        const dz = await deezer('Polka Magic Johnny Pecon');
        if (dz[0]) return applyArt(rec, dz[0].cover_xl || dz[0].cover_big, { genre: 'Polka' });
      },
    },
    {
      test: (r) => /Zillertal/i.test(r.artist),
      try: async (rec) => {
        const results = await itunes('German Beer Drinking Songs');
        const hit = results.find((r) => /beer/i.test(r.collectionName));
        if (hit) return applyArt(rec, artFromItunes(hit), { releaseDate: hit.releaseDate, genre: 'Polka' });
        const dz = await deezer('German Beer Drinking Songs');
        if (dz[0]) return applyArt(rec, dz[0].cover_xl || dz[0].cover_big, { genre: 'Polka' });
      },
    },
  ];

  for (const job of remaining) {
    const rec = records.find((r) => !r.artwork && job.test(r));
    if (!rec) continue;
    process.stdout.write(`${rec.artist} — ${rec.album} ... `);
    try {
      await job.try(rec);
      console.log(rec.artwork ? 'OK' : 'NO');
    } catch (e) {
      console.log('FAIL', e.message);
    }
    await sleep(200);
  }

  fs.writeFileSync(RECORDS, JSON.stringify(records, null, 2) + '\n');
  const missing = records.filter((r) => !r.artwork);
  console.log('\nWith art:', records.length - missing.length, '/', records.length);
  console.log('Still missing:');
  missing.forEach((r) => console.log('-', r.artist, '|', r.album));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
