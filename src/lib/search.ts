/**
 * Album lookup for the admin: turn a free-text query into a list of candidate
 * releases to choose from, rather than guessing a single match.
 *
 * iTunes is the primary source (square, high-resolution artwork); MusicBrainz
 * adds pressings and reissues iTunes does not carry.
 */
const UA = 'DustAndStarsRecords/1.0 (+https://records.dustandstars.space)';

export interface AlbumMatch {
  key: string;
  source: 'itunes' | 'musicbrainz';
  artist: string;
  album: string;
  year: number | null;
  releaseDate: string | null;
  genre: string | null;
  trackCount: number | null;
  label: string | null;
  thumbnail: string | null;
  /** Ordered best-first; the cover fetcher walks these until one works. */
  coverUrls: string[];
}

const yearOf = (s: string | null | undefined) => {
  const m = /(\d{4})/.exec(String(s ?? ''));
  return m ? Number(m[1]) : null;
};

function fromItunes(r: any): AlbumMatch | null {
  if (!r?.collectionName || !r?.artistName) return null;
  const art = String(r.artworkUrl100 || '');
  return {
    key: `it:${r.collectionId}`,
    source: 'itunes',
    artist: r.artistName,
    album: r.collectionName,
    year: yearOf(r.releaseDate),
    releaseDate: r.releaseDate ? String(r.releaseDate).slice(0, 10) : null,
    genre: r.primaryGenreName || null,
    trackCount: r.trackCount || null,
    label: r.copyright || null,
    thumbnail: art || null,
    coverUrls: art
      ? [art.replace('100x100bb', '600x600bb'), art.replace('100x100bb', '300x300bb'), art]
      : [],
  };
}

function fromMusicBrainz(r: any): AlbumMatch | null {
  if (!r?.title) return null;
  const artist = (r['artist-credit'] || []).map((a: any) => a.name).join(', ');
  if (!artist) return null;
  // Cover Art Archive is keyed by release group / release id.
  const coverUrls = [
    `https://coverartarchive.org/release/${r.id}/front-500`,
    `https://coverartarchive.org/release/${r.id}/front`,
  ];
  return {
    key: `mb:${r.id}`,
    source: 'musicbrainz',
    artist,
    album: r.title,
    year: yearOf(r.date),
    releaseDate: r.date || null,
    genre: null,
    trackCount: r['track-count'] || null,
    label: (r['label-info'] || []).map((l: any) => l?.label?.name).filter(Boolean)[0] || null,
    thumbnail: coverUrls[0],
    coverUrls,
  };
}

async function itunesSearch(query: string) {
  try {
    const url =
      'https://itunes.apple.com/search?entity=album&limit=15&term=' +
      encodeURIComponent(query);
    const r = await fetch(url, { headers: { 'User-Agent': UA } });
    const data: any = await r.json();
    return (data?.results || []).map(fromItunes).filter(Boolean) as AlbumMatch[];
  } catch {
    return [];
  }
}

async function musicBrainzSearch(query: string) {
  try {
    const url =
      'https://musicbrainz.org/ws/2/release?fmt=json&limit=8&query=' +
      encodeURIComponent(query);
    const r = await fetch(url, { headers: { 'User-Agent': UA } });
    const data: any = await r.json();
    return (data?.releases || []).map(fromMusicBrainz).filter(Boolean) as AlbumMatch[];
  } catch {
    return [];
  }
}

/** Candidates for a query, iTunes first, then MusicBrainz pressings. */
export async function searchAlbums(query: string, limit = 10): Promise<AlbumMatch[]> {
  const q = query.trim();
  if (!q) return [];
  const [itunes, mb] = await Promise.all([itunesSearch(q), musicBrainzSearch(q)]);

  const out: AlbumMatch[] = [];
  const seen = new Set<string>();
  for (const m of [...itunes, ...mb]) {
    const dupe = `${m.artist.toLowerCase()}|${m.album.toLowerCase()}|${m.year ?? ''}`;
    if (seen.has(dupe)) continue;
    seen.add(dupe);
    out.push(m);
    if (out.length >= limit) break;
  }
  return out;
}
