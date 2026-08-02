/**
 * Server-side record cover fetch (runs in the Worker) using the iTunes Search
 * API, which returns square album art. We upscale the 100px thumb URL to 600px.
 */
const UA = 'DustAndStarsRecords/1.0 (+https://records.dustandstars.space)';

const norm = (s: string) =>
  String(s ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

function score(aArtist: string, aAlbum: string, bArtist: string, bAlbum: string) {
  const artistOk = norm(aArtist) === norm(bArtist) || norm(bArtist).includes(norm(aArtist));
  const albumOk = norm(aAlbum) === norm(bAlbum) || norm(bAlbum).includes(norm(aAlbum));
  return (artistOk ? 2 : 0) + (albumOk ? 2 : 0);
}

/**
 * Walks candidate URLs and returns the first usable image. Used for artwork the
 * user picked from search results, where the match is already decided.
 */
export async function fetchCoverFromUrls(
  candidates: string[]
): Promise<{ buf: ArrayBuffer; contentType: string } | null> {
  for (const url of candidates) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA } });
      if (!res.ok) continue;
      const buf = await res.arrayBuffer();
      if (buf.byteLength < 3000) continue;
      return { buf, contentType: res.headers.get('content-type') || 'image/jpeg' };
    } catch {
      /* try the next candidate */
    }
  }
  return null;
}

export async function fetchRecordCover(
  artist: string,
  album: string
): Promise<{ buf: ArrayBuffer; contentType: string } | null> {
  try {
    const url =
      'https://itunes.apple.com/search?entity=album&limit=8&term=' +
      encodeURIComponent(`${artist} ${album}`);
    const data: any = await (await fetch(url, { headers: { 'User-Agent': UA } })).json();
    const results: any[] = data?.results || [];
    let best: any = null;
    let bestScore = -1;
    for (const r of results) {
      const s = score(artist, album, r.artistName || '', r.collectionName || '');
      if (s > bestScore && r.artworkUrl100) {
        bestScore = s;
        best = r;
      }
    }
    if (!best || bestScore < 2) return null;
    const big = String(best.artworkUrl100).replace('100x100bb', '600x600bb');
    const res = await fetch(big, { headers: { 'User-Agent': UA } });
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    if (buf.byteLength < 3000) return null;
    return { buf, contentType: res.headers.get('content-type') || 'image/jpeg' };
  } catch {
    return null;
  }
}
