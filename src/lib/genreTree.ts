import genreTree from "../data/genre-tree.json";

export type GenreFamily = keyof typeof genreTree;

const PARENT_OF = new Map<string, string>();
const CHILDREN_OF = new Map<string, string[]>();

for (const [family, children] of Object.entries(genreTree)) {
  CHILDREN_OF.set(family, children);
  PARENT_OF.set(family, family);
  for (const child of children) {
    PARENT_OF.set(child, family);
  }
}

export function parentOf(genre: string | null | undefined): string | null {
  if (!genre) return null;
  return PARENT_OF.get(genre) ?? "Other";
}

export function childrenOf(family: string): string[] {
  return CHILDREN_OF.get(family) ?? [];
}

export function families(): string[] {
  return Object.keys(genreTree);
}

/** All selectable leaf + family labels that appear in the tree. */
export function allKnownGenres(): string[] {
  const out = new Set<string>();
  for (const [family, children] of Object.entries(genreTree)) {
    out.add(family);
    for (const c of children) out.add(c);
  }
  return [...out];
}

export function genresOf(rec: {
  genres?: string[] | null;
  genre?: string | null;
}): string[] {
  if (Array.isArray(rec.genres) && rec.genres.length) {
    return rec.genres.filter(Boolean);
  }
  return rec.genre ? [rec.genre] : [];
}

/** Display as "Rock › Shoegaze" paths, deduped by leaf. */
export function genrePaths(genres: string[]): string[] {
  const seen = new Set<string>();
  const paths: string[] = [];
  for (const g of genres) {
    if (!g || seen.has(g)) continue;
    seen.add(g);
    const parent = parentOf(g);
    if (!parent || parent === g) paths.push(g);
    else paths.push(`${parent} › ${g}`);
  }
  return paths;
}

/**
 * Filter value formats:
 * - "" → all
 * - "family:Rock" → any genre in Rock family (including Rock itself)
 * - "Shoegaze" → exact leaf match
 */
export function matchesGenreFilter(genres: string[], filter: string): boolean {
  if (!filter) return true;
  if (filter.startsWith("family:")) {
    const family = filter.slice("family:".length);
    return genres.some((g) => g === family || parentOf(g) === family);
  }
  return genres.includes(filter);
}

/** Build optgroups for the genre <select>, only including families/leaves present in data. */
export function buildGenreFilterOptions(
  presentGenres: string[]
): { family: string; options: { value: string; label: string }[] }[] {
  const present = new Set(presentGenres);
  const presentFamilies = new Set<string>();
  for (const g of present) {
    const p = parentOf(g);
    if (p) presentFamilies.add(p);
    if (CHILDREN_OF.has(g)) presentFamilies.add(g);
  }

  const groups: { family: string; options: { value: string; label: string }[] }[] = [];
  for (const family of families()) {
    if (!presentFamilies.has(family)) continue;
    const kids = childrenOf(family).filter((c) => present.has(c));
    const options: { value: string; label: string }[] = [
      { value: `family:${family}`, label: `All ${family}` },
    ];
    // Include the family label itself if albums are tagged with it directly
    if (present.has(family) && !kids.includes(family)) {
      // "All Rock" already covers family:Rock; skip duplicate exact Rock unless we want it
    }
    for (const kid of kids.sort((a, b) => a.localeCompare(b))) {
      options.push({ value: kid, label: kid });
    }
    groups.push({ family, options });
  }
  return groups;
}
