/**
 * Download remote cover art into public/records/covers/ and rewrite
 * records.json artwork paths to local URLs. Fixes Deezer hotlink / CDN
 * failures in the browser.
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
      Referer: 'https://www.deezer.com/',
    },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 500) throw new Error('too small');
  fs.writeFileSync(dest, buf);
  return buf.length;
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const records = JSON.parse(fs.readFileSync(RECORDS, 'utf8'));
  let ok = 0;
  let skip = 0;
  let fail = 0;

  for (let i = 0; i < records.length; i++) {
    const rec = records[i];
    const art = rec.artwork;
    if (!art) {
      skip++;
      continue;
    }
    if (typeof art === 'string' && art.startsWith('/records/covers/')) {
      skip++;
      ok++;
      continue;
    }

    const slug = slugFor(rec);
    const dest = path.join(OUT_DIR, `${slug}.jpg`);
    const localUrl = `/records/covers/${slug}.jpg`;

    try {
      if (!fs.existsSync(dest)) {
        await download(art, dest);
        await sleep(80);
      }
      rec.artwork = localUrl;
      // keep original remote as fallback for re-enrich tooling
      if (!rec.artworkRemote && /^https?:/i.test(art)) {
        rec.artworkRemote = art;
      }
      ok++;
    } catch (err) {
      fail++;
      console.warn(`FAIL ${rec.artist} — ${rec.album}: ${err.message}`);
    }

    if ((i + 1) % 25 === 0 || i + 1 === records.length) {
      console.log(`Progress ${i + 1}/${records.length} (ok ${ok}, fail ${fail})`);
    }
  }

  fs.writeFileSync(RECORDS, JSON.stringify(records, null, 2) + '\n', 'utf8');
  console.log(`\nDone. Local covers: ${ok}, failed: ${fail}, no-art skipped: ${skip - ok}`);
  console.log(`Wrote ${RECORDS}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
