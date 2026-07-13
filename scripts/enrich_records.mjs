import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const INPUT = path.resolve(__dirname, '../../album_listing.json');
const OUTPUT = path.resolve(__dirname, '../src/data/records.json');
const BACKUP = path.resolve(__dirname, '../src/data/records.deezer-backup.json');
const CHECKPOINT = path.resolve(__dirname, '../src/data/records.checkpoint.json');
const DELAY_MS = 220;
const BATCH_PAUSE_EVERY = 30;
const BATCH_PAUSE_MS = 20000;
const MAX_RETRIES = 5;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let itunesDisabled = false;
let failStreak = 0;

function norm(s) {
  return String(s ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function emptyToNull(v) {
  if (v == null) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
}

function tokenOverlapScore(a, b, exactPts, partialPts, fuzzyPts) {
  if (a === b) return exactPts;
  if (a.includes(b) || b.includes(a)) return partialPts;
  const at = new Set(a.split(' ').filter(Boolean));
  const bt = new Set(b.split(' ').filter(Boolean));
  let overlap = 0;
  for (const t of at) if (bt.has(t)) overlap++;
  if (overlap === 0) return -1;
  return Math.round((overlap / Math.max(at.size, bt.size)) * fuzzyPts);
}

function scoreMatch(artist, album, result) {
  const na = norm(artist);
  const nal = norm(album);
  const ra = norm(result.artistName);
  const ral = norm(result.collectionName);
  if (!na || !nal || !ra || !ral) return -1;
  const artistScore = tokenOverlapScore(na, ra, 100, 60, 40);
  const albumScore = tokenOverlapScore(nal, ral, 100, 60, 40);
  if (artistScore < 0 || albumScore < 0) return -1;
  return artistScore + albumScore;
}

function upgradeArtwork(url) {
  if (!url) return null;
  return url.replace('100x100bb', '1200x1200bb');
}

function recordKey(r) {
  return norm(r.artist) + '|' + norm(r.album);
}

function isItunesArtwork(url) {
  return typeof url === 'string' && url.includes('mzstatic.com');
}

async function itunesSearch(term, entity) {
  if (itunesDisabled) throw new Error('iTunes disabled');
  const url =
    'https://itunes.apple.com/search?term=' +
    encodeURIComponent(term) +
    '&media=music&entity=' +
    entity +
    '&limit=5';

  let lastErr = null;
  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
          Accept: 'application/json',
        },
      });
      if (res.status === 403 || res.status === 429) {
        failStreak++;
        const wait = Math.min(60000, 2500 * Math.pow(2, attempt));
        console.warn(
          '  rate limited ' +
            res.status +
            ', wait ' +
            Math.round(wait / 1000) +
            's'
        );
        if (failStreak >= 3) {
          itunesDisabled = true;
          console.warn(
            '  iTunes unavailable — using backup enrichment for remaining albums'
          );
          throw new Error('iTunes rate-limited');
        }
        await sleep(wait);
        continue;
      }
      if (!res.ok) throw new Error('iTunes HTTP ' + res.status);
      const text = await res.text();
      if (!text) {
        await sleep(1500 * (attempt + 1));
        continue;
      }
      failStreak = 0;
      return JSON.parse(text);
    } catch (err) {
      lastErr = err;
      if (itunesDisabled) throw err;
      await sleep(1000 * (attempt + 1));
    }
  }
  throw lastErr || new Error('iTunes search failed');
}

function pickBestAlbum(artist, album, results) {
  let best = null;
  let bestScore = -1;
  for (const r of results ?? []) {
    const s = scoreMatch(artist, album, r);
    if (s > bestScore) {
      bestScore = s;
      best = r;
    }
  }
  if (bestScore < 120) return null;
  return best;
}

async function enrichFromItunes(artist, album, out) {
  const albumData = await itunesSearch(artist + ' ' + album, 'album');
  await sleep(DELAY_MS);
  const match = pickBestAlbum(artist, album, albumData.results);
  if (!match) return false;

  out.artwork = upgradeArtwork(match.artworkUrl100) || null;
  if (match.releaseDate) {
    const d = String(match.releaseDate).slice(0, 10);
    out.releaseDate = d;
    const y = parseInt(d.slice(0, 4), 10);
    out.year = Number.isFinite(y) ? y : null;
  }
  // Prefer API genre over spreadsheet when available.
  if (match.primaryGenreName) out.genre = match.primaryGenreName;

  const collectionId = match.collectionId;
  try {
    const songData = await itunesSearch(artist + ' ' + album, 'song');
    await sleep(DELAY_MS);
    const songs = songData.results ?? [];
    let preview = null;
    if (collectionId != null) {
      preview = songs.find(
        (t) => t.collectionId === collectionId && t.previewUrl
      );
    }
    if (!preview) {
      preview = songs.find(
        (t) => t.previewUrl && scoreMatch(artist, album, t) >= 120
      );
    }
    if (!preview) preview = songs.find((t) => t.previewUrl);
    out.previewUrl = preview?.previewUrl ?? null;
  } catch {
    // optional
  }
  return Boolean(out.artwork);
}

function applyBackup(out, backup) {
  if (!backup) return;
  if (!out.artwork && backup.artwork) out.artwork = backup.artwork;
  if (!out.previewUrl && backup.previewUrl) out.previewUrl = backup.previewUrl;
  if (!out.releaseDate && backup.releaseDate) out.releaseDate = backup.releaseDate;
  if (!out.year && backup.year) out.year = backup.year;
  // Prefer Deezer/API genre over spreadsheet when backup has one.
  if (backup.genre) out.genre = backup.genre;
}

async function enrichOne(row, backup) {
  const artist = emptyToNull(row['Band']) ?? '';
  const album = emptyToNull(row['Album Name']) ?? '';
  const sheetGenre = emptyToNull(row['Genre']);

  const out = {
    artist: artist || null,
    album: album || null,
    genre: sheetGenre,
    purchased: emptyToNull(row['Purchased']),
    anecdote: emptyToNull(row['Anecdote']),
    where: emptyToNull(row['Where Purchased']),
    artwork: null,
    releaseDate: null,
    previewUrl: null,
    year: null,
  };

  if (!artist || !album) return out;

  if (!itunesDisabled) {
    try {
      await enrichFromItunes(artist, album, out);
    } catch {
      // fall through to backup
    }
  }

  applyBackup(out, backup);
  return out;
}

function sortRecords(a, b) {
  const aa = (a.artist ?? '').toLowerCase();
  const bb = (b.artist ?? '').toLowerCase();
  if (aa !== bb) return aa < bb ? -1 : 1;
  const al = (a.album ?? '').toLowerCase();
  const bl = (b.album ?? '').toLowerCase();
  if (al !== bl) return al < bl ? -1 : 1;
  return 0;
}

async function main() {
  const raw = JSON.parse(fs.readFileSync(INPUT, 'utf8'));
  const have = raw.HAVE;
  if (!have?.rows) {
    console.error('HAVE sheet not found');
    process.exit(1);
  }

  const rows = have.rows;
  console.log('Enriching ' + rows.length + ' HAVE albums...');
  console.log('Primary: iTunes Search API; fallback: prior enriched backup');

  const backupByKey = new Map();
  if (fs.existsSync(BACKUP)) {
    const arr = JSON.parse(fs.readFileSync(BACKUP, 'utf8'));
    for (const r of arr) backupByKey.set(recordKey(r), r);
    console.log('Loaded backup enrichments: ' + backupByKey.size);
  }

  // Prefer existing mzstatic matches from checkpoint/output
  const itunesPrior = new Map();
  for (const p of [CHECKPOINT, OUTPUT]) {
    if (!fs.existsSync(p)) continue;
    try {
      const arr = JSON.parse(fs.readFileSync(p, 'utf8'));
      for (const r of arr) {
        if (isItunesArtwork(r.artwork)) itunesPrior.set(recordKey(r), r);
      }
    } catch {
      // ignore
    }
  }
  console.log('Existing iTunes artwork matches: ' + itunesPrior.size);

  // Probe iTunes once
  try {
    const probe = await itunesSearch('Radiohead OK Computer', 'album');
    console.log('iTunes probe OK, resultCount=' + (probe.resultCount ?? 0));
    await sleep(DELAY_MS);
  } catch {
    console.warn('iTunes probe failed — will rely on backup enrichment');
  }

  const records = [];
  let artworkCount = 0;
  let previewCount = 0;
  let dateCount = 0;
  let itunesArt = 0;
  let genreFromApi = 0;
  let reusedItunes = 0;
  let fetched = 0;

  for (let i = 0; i < rows.length; i++) {
    const artist = emptyToNull(rows[i]['Band']) ?? '';
    const album = emptyToNull(rows[i]['Album Name']) ?? '';
    const key = norm(artist) + '|' + norm(album);
    const backup = backupByKey.get(key);
    const prior = itunesPrior.get(key);
    let rec;

    if (prior && isItunesArtwork(prior.artwork)) {
      rec = {
        artist: artist || null,
        album: album || null,
        genre: prior.genre || emptyToNull(rows[i]['Genre']) || null,
        purchased: emptyToNull(rows[i]['Purchased']),
        anecdote: emptyToNull(rows[i]['Anecdote']),
        where: emptyToNull(rows[i]['Where Purchased']),
        artwork: prior.artwork,
        releaseDate: prior.releaseDate ?? null,
        previewUrl: prior.previewUrl ?? null,
        year: prior.year ?? null,
      };
      applyBackup(rec, backup); // fill missing preview etc.
      reusedItunes++;
    } else {
      const beforeGenre = emptyToNull(rows[i]['Genre']);
      rec = await enrichOne(rows[i], backup);
      fetched++;
      if (!beforeGenre && rec.genre) genreFromApi++;
      await sleep(DELAY_MS);
      if (
        fetched > 0 &&
        fetched % BATCH_PAUSE_EVERY === 0 &&
        !itunesDisabled
      ) {
        console.log('Batch pause ' + BATCH_PAUSE_MS / 1000 + 's...');
        await sleep(BATCH_PAUSE_MS);
      }
    }

    records.push(rec);
    if (rec.artwork) artworkCount++;
    if (rec.previewUrl) previewCount++;
    if (rec.releaseDate) dateCount++;
    if (isItunesArtwork(rec.artwork)) itunesArt++;

    if ((i + 1) % 20 === 0 || i + 1 === rows.length) {
      console.log(
        'Progress: ' +
          (i + 1) +
          '/' +
          rows.length +
          ' (artwork: ' +
          artworkCount +
          ', previews: ' +
          previewCount +
          ', itunesArt: ' +
          itunesArt +
          ', fetched: ' +
          fetched +
          ')'
      );
      fs.writeFileSync(CHECKPOINT, JSON.stringify(records, null, 2) + '\n', 'utf8');
    }
  }

  records.sort(sortRecords);
  fs.writeFileSync(OUTPUT, JSON.stringify(records, null, 2) + '\n', 'utf8');
  if (fs.existsSync(CHECKPOINT)) fs.unlinkSync(CHECKPOINT);

  console.log('\n=== Summary ===');
  console.log('Total records: ' + records.length);
  console.log('Matched artwork: ' + artworkCount);
  console.log('iTunes (mzstatic) artwork: ' + itunesArt);
  console.log('With preview: ' + previewCount);
  console.log('With releaseDate: ' + dateCount);
  console.log('Genre filled from APIs: ' + genreFromApi);
  console.log('Reused prior iTunes: ' + reusedItunes);
  console.log('Newly processed: ' + fetched);
  console.log('Wrote: ' + OUTPUT);

  console.log('\n=== Sample enriched records ===');
  const samples = records.filter((r) => r.artwork).slice(0, 5);
  for (const s of samples) console.log(JSON.stringify(s, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});