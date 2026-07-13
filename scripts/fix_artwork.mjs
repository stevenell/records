/**
 * Fix typos, rematch bad covers, fill missing artwork via iTunes + Deezer.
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

/** Display-name corrections (typos in the spreadsheet). */
const CORRECTIONS = [
  {
    match: { artist: /^Ani Difranco$/i, album: /.*/ },
    set: { artist: 'Ani DiFranco' },
  },
  {
    match: { artist: /^Black Francis$/i, album: /^Blue Finger$/i },
    set: { album: 'Bluefinger' },
  },
  {
    match: { artist: /^David Bowie$/i, album: /^Black Star$/i },
    set: { album: 'Blackstar' },
  },
  {
    match: { artist: /^Elbow$/i, album: /^The Seldom Seen Kind$/i },
    set: { album: 'The Seldom Seen Kid' },
  },
  {
    match: { artist: /^Fiona Apple$/i, album: /Bold Cutters/i },
    set: { album: 'Fetch the Bolt Cutters' },
  },
  {
    match: { artist: /^Hot Chip$/i, album: /Strongerer/i },
    set: { album: 'Coming on Strong' },
  },
  {
    match: { artist: /^Petite Noir$/i, album: /^Mother Father$/i },
    set: { album: 'MotherFather' },
  },
  {
    match: { artist: /^Sigur Ros$/i, album: /Aegatius|Bizium/i },
    set: { artist: 'Sigur Rós', album: 'Ágætis byrjun' },
  },
  {
    match: { artist: /Stone Temple Piolets/i, album: /.*/ },
    set: { artist: 'Stone Temple Pilots' },
  },
  {
    match: { artist: /^Todd Rundgren$/i, album: /polular/i },
    set: { album: 'The Ever Popular Tortured Artist Effect' },
  },
  {
    match: { artist: /^Trampled by Turtles$/i, album: /Life Is Food/i },
    set: { album: 'Life Is Good on the Open Road' },
  },
  {
    match: { artist: /^My Bloody Valentine$/i, album: /^MBV$/i },
    set: { album: 'm b v' },
  },
  {
    match: { artist: /^!!!$/i, album: /^Let it be Blue$/i },
    set: { album: 'Let It Be Blue' },
  },
  {
    match: { artist: /^Elvis$/i, album: /Golden Record/i },
    set: { artist: 'Elvis Presley', album: "Elvis' Golden Records, Vol. 3" },
  },
];

/** Force re-fetch even if artwork exists (known bad matches). */
const FORCE_REFETCH = [
  { artist: /^Cream$/i, album: /^Heavy Cream$/i },
  { artist: /^Hot Chip$/i, album: /Coming on Strong/i },
  { artist: /^Fiona Apple$/i, album: /Bolt Cutters/i },
  { artist: /^Stone Temple Pilots$/i, album: /No\.?\s*4/i },
  { artist: /^A Place to Bury Strangers$/i, album: /^Exploding Head$/i },
];

/** Extra search queries when display name still fails. */
const SEARCH_ALIASES = {
  'cream|heavy cream': [
    'artist:"Cream" album:"Heavy Cream"',
    'Cream Heavy Cream 1972',
  ],
  'black francis|bluefinger': [
    'artist:"Black Francis" album:"Bluefinger"',
    'Black Francis Bluefinger',
  ],
  'david bowie|blackstar': [
    'artist:"David Bowie" album:"★"',
    'artist:"David Bowie" album:"Blackstar"',
    'David Bowie Blackstar',
  ],
  'fiona apple|fetch the bolt cutters': [
    'artist:"Fiona Apple" album:"Fetch the Bolt Cutters"',
    'Fiona Apple Fetch the Bolt Cutters',
  ],
  'pixies|come on pilgrim': [
    'artist:"Pixies" album:"Surfer Rosa"',
    'Pixies Surfer Rosa',
    'Pixies Come On Pilgrim',
  ],
  'stone temple pilots|no 4': [
    'artist:"Stone Temple Pilots" album:"No. 4"',
    'Stone Temple Pilots No.4',
  ],
  'ani difranco|unprecedented': [
    'Ani DiFranco Unprecedented Shit',
    'Ani DiFranco Unprecedented',
  ],
  'flower travellin|anywhere': [
    'Flower Travellin\' Band Anywhere',
    'Flower Travelling Band Anywhere',
  ],
  'cage the elephant|shiver': [
    'Cage the Elephant Shiver',
    'Cage The Elephant Melophobia', // EP often bundled; try shiver alone first
  ],
  'jozef van wissem|only lovers': [
    'SQÜRL Only Lovers Left Alive',
    'Jozef Van Wissem Only Lovers Left Alive',
  ],
  'say hi|wishes and the glitch': [
    'Say Hi The Wishes and the Glitch',
    'Say Hi to Your Mom The Wishes and the Glitch',
  ],
  'various|inside llewyn': ['Inside Llewyn Davis Original Soundtrack'],
  'various|scott pilgrim': [
    'Scott Pilgrim vs. the World Original Motion Picture Soundtrack',
  ],
  'johnny pecon|polka magic': ['Johnny Pecon Polka Magic', 'Polka Magic Pecon'],
  'the zillertal band|german beer': [
    'Zillertal German Beer Drinking Songs',
    'Zillertaler German Beer',
  ],
};

function norm(s) {
  return String(s ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function keyOf(artist, album) {
  return `${norm(artist)}|${norm(album)}`;
}

function aliasKey(artist, album) {
  return `${norm(artist).split(' ').slice(0, 3).join(' ')}|${norm(album)
    .split(' ')
    .slice(0, 4)
    .join(' ')}`;
}

function findAliases(artist, album) {
  const k = keyOf(artist, album);
  for (const [pattern, queries] of Object.entries(SEARCH_ALIASES)) {
    const [ap, alp] = pattern.split('|');
    if (norm(artist).includes(ap) && norm(album).includes(alp.replace(/\s+/g, ' '))) {
      return queries;
    }
    // looser: check each side
    if (k.includes(ap.split(' ')[0]) && norm(album).includes(alp.split(' ')[0])) {
      // continue to more specific
    }
  }
  // direct map lookup by partial
  for (const [pattern, queries] of Object.entries(SEARCH_ALIASES)) {
    const [ap, alp] = pattern.split('|');
    if (norm(artist).includes(ap) && norm(album).includes(alp)) return queries;
  }
  return [];
}

function scorePair(artist, album, ra, ral) {
  const na = norm(artist);
  const nal = norm(album);
  const a = norm(ra);
  const al = norm(ral);
  if (!na || !nal || !a || !al) return -1;
  let s = 0;
  if (a === na) s += 100;
  else if (a.includes(na) || na.includes(a)) s += 70;
  else {
    const at = new Set(na.split(' ').filter(Boolean));
    const bt = new Set(a.split(' ').filter(Boolean));
    let o = 0;
    for (const t of at) if (bt.has(t)) o++;
    if (o === 0) return -1;
    s += Math.round((o / Math.max(at.size, bt.size)) * 40);
  }
  if (al === nal) s += 100;
  else if (al.includes(nal) || nal.includes(al)) s += 70;
  else {
    const at = new Set(nal.split(' ').filter(Boolean));
    const bt = new Set(al.split(' ').filter(Boolean));
    let o = 0;
    for (const t of at) if (bt.has(t)) o++;
    if (o === 0) return -1;
    s += Math.round((o / Math.max(at.size, bt.size)) * 40);
  }
  return s;
}

function upgradeItunesArt(url) {
  if (!url) return null;
  return url.replace('100x100bb', '1200x1200bb').replace('60x60bb', '1200x1200bb');
}

async function itunesAlbums(term) {
  const url =
    'https://itunes.apple.com/search?term=' +
    encodeURIComponent(term) +
    '&media=music&entity=album&limit=8';
  const res = await fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
      Accept: 'application/json',
    },
  });
  if (!res.ok) throw new Error('iTunes ' + res.status);
  const j = await res.json();
  return (j.results || []).map((r) => ({
    artist: r.artistName,
    album: r.collectionName,
    artwork: upgradeItunesArt(r.artworkUrl100),
    releaseDate: r.releaseDate ? String(r.releaseDate).slice(0, 10) : null,
    genre: r.primaryGenreName || null,
    source: 'itunes',
  }));
}

async function deezerAlbums(term) {
  const url =
    'https://api.deezer.com/search/album?q=' +
    encodeURIComponent(term) +
    '&limit=8';
  const res = await fetch(url, {
    headers: { 'User-Agent': 'DustAndStarsRecords/1.1', Accept: 'application/json' },
  });
  if (!res.ok) throw new Error('Deezer ' + res.status);
  const j = await res.json();
  return (j.data || []).map((a) => ({
    artist: a.artist?.name,
    album: a.title,
    artwork: a.cover_xl || a.cover_big || a.cover_medium || null,
    releaseDate: a.release_date || null,
    genre: null,
    source: 'deezer',
    id: a.id,
  }));
}

async function deezerGenre(albumId) {
  try {
    const res = await fetch('https://api.deezer.com/album/' + albumId, {
      headers: { 'User-Agent': 'DustAndStarsRecords/1.1', Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const j = await res.json();
    return j.genres?.data?.[0]?.name || null;
  } catch {
    return null;
  }
}

async function musicBrainzCover(artist, album) {
  const q = `artist:"${artist}" AND release:"${album}"`;
  const url =
    'https://musicbrainz.org/ws/2/release/?query=' +
    encodeURIComponent(q) +
    '&fmt=json&limit=5';
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'DustAndStarsRecords/1.1 (dustandstars.space)',
      Accept: 'application/json',
    },
  });
  if (!res.ok) return null;
  const j = await res.json();
  const releases = j.releases || [];
  let best = null;
  let bestScore = -1;
  for (const r of releases) {
    const ra = r['artist-credit']?.[0]?.name || r['artist-credit']?.[0]?.artist?.name;
    const s = scorePair(artist, album, ra, r.title);
    if (s > bestScore) {
      bestScore = s;
      best = r;
    }
  }
  if (!best || bestScore < 110) return null;
  const coverUrl = `https://coverartarchive.org/release/${best.id}/front-500`;
  const probe = await fetch(coverUrl, { method: 'HEAD', redirect: 'follow' });
  if (!probe.ok) return null;
  return {
    artist: best['artist-credit']?.[0]?.name || artist,
    album: best.title,
    artwork: coverUrl,
    releaseDate: best.date || null,
    genre: null,
    source: 'musicbrainz',
    _score: bestScore,
  };
}

function pickBest(artist, album, candidates, minScore = 120) {
  let best = null;
  let bestScore = -1;
  for (const c of candidates) {
    let s = scorePair(artist, album, c.artist, c.album);
    // Prefer classic Cream compilation over random "Heavy Cream" singles
    if (norm(artist) === 'cream' && norm(album) === 'heavy cream') {
      if (norm(c.artist) !== 'cream') s -= 200;
      if (/thriftworks|izzy|single/i.test(c.album || '')) s -= 200;
      if (c.releaseDate && c.releaseDate.slice(0, 4) <= '1975') s += 30;
    }
    // Prefer original Exploding Head (~2009) over reissues dated 2026
    if (norm(artist).includes('place to bury') && norm(album).includes('exploding')) {
      const y = parseInt((c.releaseDate || '').slice(0, 4), 10);
      if (y >= 2020) s -= 40;
      if (y >= 2008 && y <= 2011) s += 40;
    }
    if (s > bestScore) {
      bestScore = s;
      best = c;
    }
  }
  if (!best || bestScore < minScore) return null;
  return { ...best, _score: bestScore };
}

async function resolveMatch(artist, album) {
  const queries = [
    `${artist} ${album}`,
    ...findAliases(artist, album),
  ];
  const seen = new Set();
  const all = [];
  for (const q of queries) {
    if (seen.has(q)) continue;
    seen.add(q);
    try {
      const itunes = await itunesAlbums(q);
      all.push(...itunes);
      await sleep(120);
    } catch {
      /* continue */
    }
    try {
      const deezer = await deezerAlbums(q);
      all.push(...deezer);
      await sleep(120);
    } catch {
      /* continue */
    }
  }
  let match = pickBest(artist, album, all, 110);
  // For combined Pixies release, Surfer Rosa is fine art
  if (!match && /pilgrim.*surfer|surfer.*pilgrim/i.test(album)) {
    match = pickBest('Pixies', 'Surfer Rosa', all, 100);
  }
  if (match?.source === 'deezer' && match.id && !match.genre) {
    match.genre = await deezerGenre(match.id);
    await sleep(80);
  }
  if (!match?.artwork) {
    try {
      match = await musicBrainzCover(artist, album);
      await sleep(1100); // MusicBrainz rate limit
    } catch {
      /* optional */
    }
  }
  return match;
}

function slugFor(rec) {
  const base = `${rec.artist || ''}__${rec.album || ''}`
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  const hash = crypto
    .createHash('sha1')
    .update(`${rec.artist}|${rec.album}`)
    .digest('hex')
    .slice(0, 8);
  return `${base || 'cover'}-${hash}`;
}

async function download(url, dest) {
  const res = await fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
      Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
      Referer: 'https://www.apple.com/',
    },
  });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 500) throw new Error('too small');
  fs.writeFileSync(dest, buf);
}

function applyCorrections(rec) {
  let changed = false;
  for (const rule of CORRECTIONS) {
    if (rule.match.artist.test(rec.artist || '') && rule.match.album.test(rec.album || '')) {
      for (const [k, v] of Object.entries(rule.set)) {
        if (rec[k] !== v) {
          rec[k] = v;
          changed = true;
        }
      }
    }
  }
  return changed;
}

function needsForce(rec) {
  return FORCE_REFETCH.some(
    (r) => r.artist.test(rec.artist || '') && r.album.test(rec.album || '')
  );
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const records = JSON.parse(fs.readFileSync(RECORDS, 'utf8'));

  let typoFixes = 0;
  for (const rec of records) {
    if (applyCorrections(rec)) typoFixes++;
  }
  console.log('Typo/display fixes:', typoFixes);

  const targets = records.filter((r) => !r.artwork || needsForce(r));
  console.log('Targets to (re)match:', targets.length);

  let filled = 0;
  let failed = 0;

  for (let i = 0; i < targets.length; i++) {
    const rec = targets[i];
    process.stdout.write(
      `[${i + 1}/${targets.length}] ${rec.artist} — ${rec.album} ... `
    );
    try {
      const match = await resolveMatch(rec.artist, rec.album);
      if (!match?.artwork) {
        console.log('NO MATCH');
        failed++;
        continue;
      }
      const slug = slugFor(rec);
      const dest = path.join(OUT_DIR, `${slug}.jpg`);
      await download(match.artwork, dest);
      rec.artwork = `/records/covers/${slug}.jpg`;
      rec.artworkRemote = match.artwork;
      if (match.releaseDate) {
        rec.releaseDate = match.releaseDate;
        const y = parseInt(match.releaseDate.slice(0, 4), 10);
        rec.year = Number.isFinite(y) ? y : rec.year;
      }
      if (match.genre) rec.genre = match.genre;
      console.log(`OK (${match.source}, ${match._score}) ${match.album} [${rec.year}]`);
      filled++;
      await sleep(100);
    } catch (err) {
      console.log('FAIL', err.message);
      failed++;
      await sleep(300);
    }
  }

  // Title-case genre cleanup
  for (const rec of records) {
    if (!rec.genre) continue;
    rec.genre = String(rec.genre)
      .trim()
      .replace(/\w\S*/g, (t) => t.charAt(0).toUpperCase() + t.slice(1).toLowerCase())
      .replace(/\bAnd\b/g, 'and')
      .replace(/\bR&b\b/gi, 'R&B')
      .replace(/\bDj\b/g, 'DJ');
  }

  records.sort((a, b) => {
    const aa = (a.artist || '').toLowerCase();
    const bb = (b.artist || '').toLowerCase();
    if (aa !== bb) return aa < bb ? -1 : 1;
    const al = (a.album || '').toLowerCase();
    const bl = (b.album || '').toLowerCase();
    if (al !== bl) return al < bl ? -1 : 1;
    return 0;
  });

  fs.writeFileSync(RECORDS, JSON.stringify(records, null, 2) + '\n', 'utf8');
  const withArt = records.filter((r) => r.artwork).length;
  console.log('\nDone.');
  console.log('Filled/updated:', filled);
  console.log('Still missing/failed:', failed);
  console.log('With artwork now:', withArt, '/', records.length);

  const cream = records.find((r) => r.artist === 'Cream' && /Heavy Cream/i.test(r.album));
  console.log('Cream check:', cream && { year: cream.year, genre: cream.genre, art: cream.artwork, remote: cream.artworkRemote });
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
