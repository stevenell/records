/**
 * Enrich each record with multiple genres from MusicBrainz release-group tags.
 * Writes `genres: string[]` and sets `genre` to the primary tag for compatibility.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RECORDS = path.resolve(__dirname, '../src/data/records.json');
const CHECKPOINT = path.resolve(__dirname, '../src/data/genres.checkpoint.json');
const DELAY_MS = 1100; // MusicBrainz courtesy rate limit
const UA = 'DustAndStarsRecords/1.3 (https://records.dustandstars.space)';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function norm(s) {
  return String(s ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Map raw MB / Deezer tags → display labels. Unmapped tags are dropped. */
const TAG_MAP = new Map(
  Object.entries({
    // rock family
    rock: 'Rock',
    'classic rock': 'Classic Rock',
    'hard rock': 'Hard Rock',
    'psychedelic rock': 'Psychedelic',
    psychedelic: 'Psychedelic',
    psych: 'Psychedelic',
    'garage rock': 'Garage Rock',
    'garage': 'Garage Rock',
    'indie rock': 'Indie Rock',
    indie: 'Indie',
    'alternative rock': 'Alternative',
    alternative: 'Alternative',
    'art rock': 'Art Rock',
    'progressive rock': 'Prog Rock',
    'prog rock': 'Prog Rock',
    progressive: 'Prog Rock',
    'post rock': 'Post-Rock',
    'post-rock': 'Post-Rock',
    'math rock': 'Math Rock',
    'noise rock': 'Noise Rock',
    'experimental rock': 'Experimental',
    experimental: 'Experimental',
    grunge: 'Grunge',
    punk: 'Punk',
    'post punk': 'Post-Punk',
    'post-punk': 'Post-Punk',
    'punk rock': 'Punk',
    'new wave': 'New Wave',
    'shoegaze': 'Shoegaze',
    'dream pop': 'Dream Pop',
    'noise pop': 'Noise Pop',
    britpop: 'Britpop',
    'power pop': 'Power Pop',
    'pop rock': 'Pop Rock',
    'blues rock': 'Blues Rock',
    'folk rock': 'Folk Rock',
    'soft rock': 'Soft Rock',
    'glam rock': 'Glam Rock',
    'space rock': 'Space Rock',
    krautrock: 'Krautrock',
    'singer songwriter': 'Singer-Songwriter',
    'singer-songwriter': 'Singer-Songwriter',

    // metal
    metal: 'Metal',
    'heavy metal': 'Metal',
    'doom metal': 'Doom Metal',
    'traditional doom metal': 'Doom Metal',
    'death metal': 'Death Metal',
    'black metal': 'Black Metal',
    'thrash metal': 'Thrash Metal',
    'sludge metal': 'Sludge Metal',
    stoner: 'Stoner Rock',
    'stoner rock': 'Stoner Rock',
    'stoner metal': 'Stoner Rock',

    // electronic / dance
    electronic: 'Electronic',
    electronica: 'Electronic',
    electro: 'Electro',
    'synth pop': 'Synth-Pop',
    synthpop: 'Synth-Pop',
    'synth-pop': 'Synth-Pop',
    ambient: 'Ambient',
    downtempo: 'Downtempo',
    'trip hop': 'Trip-Hop',
    'trip-hop': 'Trip-Hop',
    idm: 'IDM',
    techno: 'Techno',
    house: 'House',
    disco: 'Disco',
    dance: 'Dance',
    industrial: 'Industrial',
    'drum and bass': 'Drum & Bass',
    'drum n bass': 'Drum & Bass',

    // pop / indie pop
    pop: 'Pop',
    'indie pop': 'Indie Pop',
    'art pop': 'Art Pop',
    'chamber pop': 'Chamber Pop',
    'baroque pop': 'Baroque Pop',
    'electropop': 'Electro-Pop',
    'electro pop': 'Electro-Pop',

    // folk / country / americana
    folk: 'Folk',
    'indie folk': 'Indie Folk',
    'folk rock': 'Folk Rock',
    country: 'Country',
    americana: 'Americana',
    bluegrass: 'Bluegrass',
    'alt country': 'Alt-Country',
    'alternative country': 'Alt-Country',

    // jazz / blues / soul / r&b
    jazz: 'Jazz',
    'acid jazz': 'Acid Jazz',
    blues: 'Blues',
    soul: 'Soul',
    funk: 'Funk',
    'r b': 'R&B',
    'r&b': 'R&B',
    'rhythm and blues': 'R&B',
    gospel: 'Gospel',
    reggae: 'Reggae',
    dub: 'Dub',
    ska: 'Ska',

    // hip-hop
    'hip hop': 'Hip-Hop',
    'hip-hop': 'Hip-Hop',
    rap: 'Hip-Hop',
    'rap hip hop': 'Hip-Hop',

    // world / latin
    latin: 'Latin',
    'latin music': 'Latin',
    afrobeat: 'Afrobeat',
    african: 'African',
    world: 'World',

    // soundtrack / other
    soundtrack: 'Soundtrack',
    score: 'Soundtrack',
    'films games': 'Soundtrack',
    'film soundtrack': 'Soundtrack',
    polka: 'Polka',
    classical: 'Classical',
    spoken: 'Spoken Word',
    comedy: 'Comedy',
    goth: 'Goth',
    gothic: 'Goth',
    'gothic rock': 'Goth',
    emo: 'Emo',
    screamo: 'Emo',
    'lo fi': 'Lo-Fi',
    'lo-fi': 'Lo-Fi',
    lofi: 'Lo-Fi',
  }).map(([k, v]) => [norm(k), v])
);

const NOISE = new Set(
  [
    'perfection',
    'favorite',
    'favourites',
    'beautiful',
    'melancholic',
    'atmospheric',
    'mysterious',
    'nocturnal',
    'seen live',
    'albums i own',
    'vinyl',
    'cd',
    'awesome',
    'love',
    'under 2000 listeners',
    'ozzy',
    '70s',
    '80s',
    '90s',
    '00s',
    '10s',
    '20s',
  ].map(norm)
);

function mapTag(raw) {
  const n = norm(raw);
  if (!n || NOISE.has(n)) return null;
  if (TAG_MAP.has(n)) return TAG_MAP.get(n);
  // try without trailing qualifiers
  return null;
}

function scoreMatch(artist, album, ra, ral) {
  const na = norm(artist);
  const nal = norm(album);
  const a = norm(ra);
  const al = norm(ral);
  if (!na || !nal || !a || !al) return -1;
  let s = 0;
  if (a === na) s += 100;
  else if (a.includes(na) || na.includes(a)) s += 60;
  else return -1;
  if (al === nal) s += 100;
  else if (al.includes(nal) || nal.includes(al)) s += 60;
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

async function mbFetch(url) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, Accept: 'application/json' },
    });
    if (res.status === 503 || res.status === 429) {
      await sleep(DELAY_MS * (attempt + 2));
      continue;
    }
    if (!res.ok) throw new Error('MB HTTP ' + res.status);
    return res.json();
  }
  throw new Error('MB retries exhausted');
}

async function fetchMbTags(artist, album) {
  const q = `artist:"${artist}" AND release:"${album}"`;
  const search = await mbFetch(
    'https://musicbrainz.org/ws/2/release/?query=' +
      encodeURIComponent(q) +
      '&fmt=json&limit=5'
  );
  await sleep(DELAY_MS);

  let best = null;
  let bestScore = -1;
  for (const r of search.releases || []) {
    const ra = r['artist-credit']?.[0]?.name || r['artist-credit']?.[0]?.artist?.name;
    const s = scoreMatch(artist, album, ra, r.title);
    if (s > bestScore) {
      bestScore = s;
      best = r;
    }
  }
  if (!best || bestScore < 110) return [];

  const full = await mbFetch(
    `https://musicbrainz.org/ws/2/release/${best.id}?inc=tags+release-groups&fmt=json`
  );
  await sleep(DELAY_MS);

  const tagCounts = new Map();
  function addTags(list, weight = 1) {
    for (const t of list || []) {
      const label = mapTag(t.name);
      if (!label) continue;
      const score = (t.count || 1) * weight;
      tagCounts.set(label, (tagCounts.get(label) || 0) + score);
    }
  }
  addTags(full.tags, 1);

  const rgId = full['release-group']?.id;
  if (rgId) {
    const rg = await mbFetch(
      `https://musicbrainz.org/ws/2/release-group/${rgId}?inc=tags&fmt=json`
    );
    await sleep(DELAY_MS);
    addTags(rg.tags, 2); // release-group tags are usually better
    // primary type as weak signal
    const pt = rg['primary-type'];
    if (pt === 'Soundtrack') tagCounts.set('Soundtrack', (tagCounts.get('Soundtrack') || 0) + 5);
  }

  return [...tagCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([label]) => label);
}

function mergeGenres(existing, incoming) {
  const out = [];
  const seen = new Set();
  for (const g of [...incoming, ...(existing || [])]) {
    if (!g) continue;
    const label = mapTag(g) || (TAG_VALUES.has(g) ? g : null);
    if (!label || seen.has(label)) continue;
    seen.add(label);
    out.push(label);
  }
  return out.slice(0, 5);
}

const TAG_VALUES = new Set([...TAG_MAP.values()]);

async function main() {
  const records = JSON.parse(fs.readFileSync(RECORDS, 'utf8'));
  let start = 0;
  if (fs.existsSync(CHECKPOINT)) {
    const cp = JSON.parse(fs.readFileSync(CHECKPOINT, 'utf8'));
    if (Array.isArray(cp) && cp.length === records.length) {
      for (let i = 0; i < cp.length; i++) records[i] = cp[i];
      start = records.findIndex((r) => !Array.isArray(r.genres) || r.genres.length === 0);
      if (start < 0) start = records.length;
      console.log('Resuming from checkpoint at', start);
    }
  }

  let updated = 0;
  for (let i = start; i < records.length; i++) {
    const rec = records[i];
    process.stdout.write(`[${i + 1}/${records.length}] ${rec.artist} — ${rec.album} ... `);
    try {
      const tags = await fetchMbTags(rec.artist, rec.album);
      const prior = rec.genres || (rec.genre ? [rec.genre] : []);
      const genres = mergeGenres(prior, tags);
      if (genres.length === 0 && rec.genre) {
        const g = mapTag(rec.genre) || (TAG_VALUES.has(rec.genre) ? rec.genre : null);
        if (g) genres.push(g);
      }
      rec.genres = genres;
      rec.genre = genres[0] || rec.genre || null;
      console.log(genres.join(', ') || '(none)');
      if (genres.length) updated++;
    } catch (err) {
      console.log('FAIL', err.message);
      if (!Array.isArray(rec.genres)) {
        const g = rec.genre ? [mapTag(rec.genre) || rec.genre].filter(Boolean) : [];
        rec.genres = g.slice(0, 5);
      }
      await sleep(DELAY_MS * 2);
    }

    if ((i + 1) % 10 === 0 || i + 1 === records.length) {
      fs.writeFileSync(CHECKPOINT, JSON.stringify(records, null, 2) + '\n');
    }
  }

  fs.writeFileSync(RECORDS, JSON.stringify(records, null, 2) + '\n');
  if (fs.existsSync(CHECKPOINT)) fs.unlinkSync(CHECKPOINT);

  const all = new Map();
  for (const r of records) {
    for (const g of r.genres || []) all.set(g, (all.get(g) || 0) + 1);
  }
  console.log('\nUpdated with tags:', updated);
  console.log('Unique genres:', all.size);
  console.log(
    [...all.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([g, n]) => `${n}\t${g}`)
      .join('\n')
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
