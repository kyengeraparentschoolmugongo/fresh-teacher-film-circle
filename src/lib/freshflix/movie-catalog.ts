import { z } from "zod";
import { TtlCache } from "./ttl-cache";
import {
  catalogKey,
  cleanLugandaTitle,
  getFeaturedLugandaCatalog,
  getRotatingVjPicks,
  getVjCatalog,
  rotationSeed,
  seededRandom,
  splitByVj,
  listVjs,
  type LugandaMovie,
} from "./luganda-movies";
import { GENRES, getAllCategories, getCategoryBySlug } from "./categories";
import { searchLugandaCatalog } from "./luganda-search";
import { dedupeAppend } from "./media-browsing";

export type MediaKind = "movie" | "tv";
export type MediaCardData = {
  id: number;
  kind: MediaKind;
  title: string;
  poster: string | null;
  backdrop: string | null;
  year: string;
  rating: number;
  overview: string;
  lugandaVj?: string;
  genreIds?: number[];
  popularity?: number;
};
export type MediaDetail = MediaCardData & {
  genres: string[];
  runtime: string;
  tagline: string;
  trailerKey: string | null;
  cast: { name: string; character: string; photo: string | null }[];
  similar: MediaCardData[];
};

const IMG = "https://image.tmdb.org/t/p/";

const responseCache = new TtlCache<any>(600_000, 600);

// Static hosting (GitHub Pages) has no server: it reads public catalog data through
// the published app's /api/public/movie-data proxy, which keeps the TMDB key server-side.
const MOVIE_DATA_ORIGIN = import.meta.env["VITE_MOVIE_DATA_ORIGIN"] as string | undefined;

async function tmdb(path: string, params: Record<string, string> = {}) {
  const cacheKey = JSON.stringify([path, Object.entries(params).sort(([a], [b]) => a.localeCompare(b))]);
  const cached = responseCache.get(cacheKey);
  if (cached !== undefined) return cached;
  let res: Response;
  if (MOVIE_DATA_ORIGIN) {
    const url = new URL("/api/public/movie-data", MOVIE_DATA_ORIGIN);
    url.searchParams.set("path", path);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    res = await fetch(url);
  } else {
    const key = process.env["TMDB_API_KEY"];
    if (!key) throw new Error("Movie data key is missing");
    const url = new URL(`https://api.themoviedb.org/3${path}`);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const headers: Record<string, string> = { accept: "application/json" };
    if (key.length > 40) headers["Authorization"] = `Bearer ${key}`;
    else url.searchParams.set("api_key", key);
    res = await fetch(url, { headers });
  }
  if (!res.ok) throw new Error(`Movie data request failed (${res.status})`);
  const value = await res.json();
  responseCache.set(cacheKey, value);
  return value as any;
}

/** Same call shape as a server function ({ data }), validated the same way. */
function validated<I, R>(parse: (d: unknown) => I, run: (input: { data: I }) => Promise<R>) {
  return (input: { data: I }) => run({ data: parse(input.data) });
}

function toCard(r: any, fallback?: MediaKind): MediaCardData | null {
  const kind: MediaKind = r.media_type === "tv" || r.media_type === "movie" ? r.media_type : (fallback ?? "movie");
  if (r.media_type === "person") return null;
  return {
    id: r.id,
    kind,
    title: r.title ?? r.name ?? "Untitled",
    poster: r.poster_path ? `${IMG}w342${r.poster_path}` : null,
    backdrop: r.backdrop_path ? `${IMG}w780${r.backdrop_path}` : null,
    year: (r.release_date ?? r.first_air_date ?? "").slice(0, 4),
    rating: Math.round((r.vote_average ?? 0) * 10) / 10,
    overview: r.overview ?? "",
    popularity: r.popularity ?? 0,
    genreIds: r.genre_ids ?? (r.genres ?? []).map((genre: { id: number }) => genre.id),
  };
}
const cards = (list: any[], k?: MediaKind) =>
  list.map((r) => toCard(r, k)).filter((x): x is MediaCardData => !!x);

/** A VJ's release of a movie is its own card: identity is the movie plus its translator. */
const releaseId = (card: MediaCardData) => `${card.id}-${card.lugandaVj ?? ""}`;

const lugandaTmdbCache = new TtlCache<MediaCardData | null>(600_000, 1500);

async function resolveOneLuganda(entry: LugandaMovie): Promise<MediaCardData | null> {
  const key = catalogKey(entry);
  const cached = lugandaTmdbCache.get(key);
  if (cached !== undefined) {
    return cached ? { ...cached, lugandaVj: entry.vj } : null;
  }
  const query = cleanLugandaTitle(entry.title);
  if (!query) return null;
  try {
    let res = await tmdb("/search/movie", {
      query,
      year: String(entry.year),
      include_adult: "false",
    });
    let hits: any[] = res.results ?? [];
    if (hits.length === 0) {
      res = await tmdb("/search/movie", { query, include_adult: "false" });
      hits = (res.results ?? []).filter((h: any) => {
        const y = Number.parseInt((h.release_date ?? "").slice(0, 4), 10);
        return !Number.isFinite(y) || Math.abs(y - entry.year) <= 2;
      });
    }
    const best =
      hits.find((h) => h.backdrop_path) ?? hits.find((h) => h.poster_path) ?? hits[0] ?? null;
    const card = best ? toCard(best, "movie") : null;
    lugandaTmdbCache.set(key, card);
    return card ? { ...card, lugandaVj: entry.vj } : null;
  } catch {
    return null;
  }
}

async function resolveLugandaBatch(entries: LugandaMovie[]): Promise<MediaCardData[]> {
  const out: MediaCardData[] = [];
  const seenIds = new Set<string>();
  for (let i = 0; i < entries.length; i += 6) {
    const resolved = await Promise.all(entries.slice(i, i + 6).map(resolveOneLuganda));
    for (const card of resolved) {
      if (!card || seenIds.has(releaseId(card))) continue;
      seenIds.add(releaseId(card));
      out.push(card);
    }
  }
  return out;
}

const RESOLVE_CONCURRENCY = 12;

// Resolve catalog entries with at most RESOLVE_CONCURRENCY upstream requests in flight. Only settled
// values are cached globally (never pending promises), so requests stay isolated.
async function resolveEntries(entries: LugandaMovie[]): Promise<Map<string, MediaCardData>> {
  const out = new Map<string, MediaCardData>();
  const unique = [...new Map(entries.map((e) => [catalogKey(e), e])).values()];
  for (let i = 0; i < unique.length; i += RESOLVE_CONCURRENCY) {
    const chunk = unique.slice(i, i + RESOLVE_CONCURRENCY);
    const resolved = await Promise.all(chunk.map(resolveOneLuganda));
    chunk.forEach((entry, j) => {
      const card = resolved[j];
      if (card) out.set(catalogKey(entry), card);
    });
  }
  return out;
}

function translatedGenreItems(index: Map<string, MediaCardData>, genreId: number, entries: LugandaMovie[]) {
  const seen = new Set<string>();
  return entries.flatMap((entry) => {
    const found = index.get(catalogKey(entry)) ?? lugandaTmdbCache.get(catalogKey(entry));
    if (!found?.genreIds?.includes(genreId)) return [];
    const card = { ...found, lugandaVj: entry.vj };
    if (seen.has(releaseId(card))) return [];
    seen.add(releaseId(card));
    return [card];
  });
}

const GENRE_SCAN_PAGE = 24;
const GENRE_SCAN_BUDGET = 480;
type GenreScan = { matches: MediaCardData[]; cursor: number; done: boolean };
const genreScanCache = new TtlCache<GenreScan>(3_600_000, 64);

/** Scan the catalog forward until `want` genre matches exist (or it ends); settled progress is cached per genre. */
async function scanGenreMatches(genreId: number, want: number): Promise<GenreScan> {
  const key = String(genreId);
  const prev = genreScanCache.get(key);
  const state: GenreScan = prev ? { matches: [...prev.matches], cursor: prev.cursor, done: prev.done } : { matches: [], cursor: 0, done: false };
  const seen = new Set(state.matches.map(releaseId));
  let scanned = 0;
  while (!state.done && state.matches.length < want && scanned < GENRE_SCAN_BUDGET) {
    const { items: entries, hasMore } = getVjCatalog("all", state.cursor, GENRE_SCAN_PAGE);
    const index = await resolveEntries(entries);
    for (const card of translatedGenreItems(index, genreId, entries)) {
      if (seen.has(releaseId(card))) continue;
      seen.add(releaseId(card));
      state.matches.push(card);
    }
    state.cursor += entries.length;
    scanned += entries.length;
    if (!hasMore || entries.length === 0) state.done = true;
  }
  genreScanCache.set(key, state);
  return state;
}

/** Popularity-led order with seeded jitter, so big titles lead but shelves rotate. */
export function rankByPopularity<T extends { popularity?: number; rating: number }>(items: T[], seed: number): T[] {
  const rand = seededRandom(seed);
  return items
    .map((item) => ({ item, score: Math.log1p(item.popularity ?? 0) + item.rating / 10 + rand() * 1.5 }))
    .sort((a, b) => b.score - a.score)
    .map(({ item }) => item);
}

type HomeData = { hero: MediaCardData | null; heroTrailer: string | null; rows: { title: string; items: MediaCardData[] }[]; vjs: ReturnType<typeof listVjs> };
const homeCache = new TtlCache<HomeData>(600_000, 2);

async function buildHome(): Promise<HomeData> {
  const cached = homeCache.get(String(rotationSeed()));
  if (cached) return cached;
  const vjs = listVjs();
  const seed = rotationSeed();
  const featuredEntries = getFeaturedLugandaCatalog(14, seed);
  const vjPicks = new Map(vjs.map((vj) => [vj.name, getRotatingVjPicks(vj.name, 12, seed)]));
  const lists: [string, Promise<any>, MediaKind | undefined][] = [
    ...getAllCategories().flatMap((category) => category.source.type === "tmdb-list"
      ? [[category.title, tmdb(category.source.path), category.source.kind] as [string, Promise<any>, MediaKind | undefined]]
      : []),
    ...GENRES.map(([name, id]) => [name, tmdb("/discover/movie", { with_genres: String(id), sort_by: "popularity.desc" }), "movie"] as [string, Promise<any>, MediaKind]),
  ];
  const allEntries = getVjCatalog("all", 0, Number.MAX_SAFE_INTEGER).items;
  const homeEntries = [
    ...featuredEntries,
    ...[...vjPicks.values()].flat(),
  ];
  const [index, results] = await Promise.all([
    resolveEntries(homeEntries),
    Promise.all(lists.map(([, p]) => p.catch(() => ({ results: [] })))),
  ]);
  const fromCatalog = (entries: LugandaMovie[]) => {
    const seen = new Set<string>();
    return entries.flatMap((entry) => {
      const found = index.get(catalogKey(entry));
      if (!found) return [];
      const card = { ...found, lugandaVj: entry.vj };
      if (seen.has(releaseId(card))) return [];
      seen.add(releaseId(card));
      return [card];
    });
  };
  const lugandaItems = rankByPopularity(fromCatalog(featuredEntries), seed);
  const vjResolved = vjs.map((vj) => ({
    title: vj.name,
    items: rankByPopularity(fromCatalog(vjPicks.get(vj.name) ?? []), seed + 1),
  }));
  const translatedGenres = getAllCategories().flatMap((category) =>
    category.source.type === "luganda-genre"
      ? [{ title: category.title, items: rankByPopularity(translatedGenreItems(index, category.source.genreId, allEntries), seed + 2).slice(0, 12) }]
      : []);
  const tmdbRows = lists
    .map(([title, , k], i) => ({ title, items: cards(results[i]?.results ?? [], k) }))
    .filter((r) => r.items.length);
  const rows = [
    ...(lugandaItems.length ? [{ title: "Luganda Translated", items: lugandaItems }] : []),
    ...vjResolved.filter((r) => r.items.length),
    ...translatedGenres.filter((r) => r.items.length),
    ...tmdbRows,
  ];
  const trending = tmdbRows.find((r) => r.title === "Trending now")?.items ?? [];
  const hero = trending.find((m) => m.backdrop) ?? lugandaItems.find((m) => m.backdrop) ?? null;
  let heroTrailer: string | null = null;
  if (hero) {
    try {
      const v = await tmdb(`/${hero.kind}/${hero.id}/videos`);
      const vids: any[] = v.results ?? [];
      heroTrailer = (vids.find((x) => x.site === "YouTube" && x.type === "Trailer") ?? vids.find((x) => x.site === "YouTube"))?.key ?? null;
    } catch {}
  }
  const result = { hero, heroTrailer, rows, vjs };
  if (rows.length) homeCache.set(String(seed), result);
  return result;
}

/** Shelves sent with the first page load; the rest stream in as the visitor scrolls. */
const PRIORITY_VJ_SHELVES = 4;
function splitHomeRows(data: HomeData) {
  const vjNames = new Set(data.vjs.map((vj) => vj.name));
  const vjRows = data.rows.filter((r) => vjNames.has(r.title)).slice(0, PRIORITY_VJ_SHELVES);
  const keep = new Set<string>(["Luganda Translated", "Trending now", ...vjRows.map((r) => r.title)]);
  return {
    priority: data.rows.filter((r) => keep.has(r.title)),
    rest: data.rows.filter((r) => !keep.has(r.title)),
  };
}

async function heroTrailerFor(hero: MediaCardData | null): Promise<string | null> {
  if (!hero) return null;
  try {
    const v = await tmdb(`/${hero.kind}/${hero.id}/videos`);
    const vids: any[] = v.results ?? [];
    return (vids.find((x) => x.site === "YouTube" && x.type === "Trailer") ?? vids.find((x) => x.site === "YouTube"))?.key ?? null;
  } catch {
    return null;
  }
}

const priorityCache = new TtlCache<HomeData>(600_000, 2);

/** First screen only: resolves the featured shelf, the first VJ shelves and Trending — not the whole catalog. */
async function buildPriorityHome(): Promise<HomeData> {
  const seed = rotationSeed();
  const full = homeCache.get(String(seed));
  if (full) return { ...full, rows: splitHomeRows(full).priority };
  const cached = priorityCache.get(String(seed));
  if (cached) return cached;
  const vjs = listVjs();
  const featuredEntries = getFeaturedLugandaCatalog(14, seed);
  const vjPicks = vjs.map((vj) => ({ name: vj.name, entries: getRotatingVjPicks(vj.name, 12, seed) }));
  const trendingCategory = getAllCategories().find((c) => c.title === "Trending now" && c.source.type === "tmdb-list");
  const trendingSource = trendingCategory?.source.type === "tmdb-list" ? trendingCategory.source : null;
  const trendingPromise = trendingSource
    ? tmdb(trendingSource.path).catch(() => ({ results: [] }))
    : Promise.resolve({ results: [] });
  // Resolve VJ shelves in order until enough non-empty ones exist for the first screen.
  const index = await resolveEntries([...featuredEntries, ...vjPicks.slice(0, PRIORITY_VJ_SHELVES).flatMap((v) => v.entries)]);
  const fromCatalog = (entries: LugandaMovie[]) => {
    const seen = new Set<string>();
    return entries.flatMap((entry) => {
      const found = index.get(catalogKey(entry));
      if (!found) return [];
      const card = { ...found, lugandaVj: entry.vj };
      if (seen.has(releaseId(card))) return [];
      seen.add(releaseId(card));
      return [card];
    });
  };
  const lugandaItems = rankByPopularity(fromCatalog(featuredEntries), seed);
  const vjRows: HomeData["rows"] = [];
  for (const vj of vjPicks) {
    if (vjRows.length >= PRIORITY_VJ_SHELVES) break;
    let items = fromCatalog(vj.entries);
    if (!items.length) {
      const extra = await resolveEntries(vj.entries);
      for (const [k, v] of extra) index.set(k, v);
      items = fromCatalog(vj.entries);
    }
    if (items.length) vjRows.push({ title: vj.name, items: rankByPopularity(items, seed + 1) });
  }
  const trendingRes = await trendingPromise;
  const trending = cards(trendingRes?.results ?? [], trendingSource?.kind);
  const rows = [
    ...(lugandaItems.length ? [{ title: "Luganda Translated", items: lugandaItems }] : []),
    ...vjRows,
    ...(trending.length ? [{ title: "Trending now", items: trending }] : []),
  ];
  const hero = trending.find((m) => m.backdrop) ?? lugandaItems.find((m) => m.backdrop) ?? null;
  const result = { hero, heroTrailer: await heroTrailerFor(hero), rows, vjs };
  if (rows.length) priorityCache.set(String(seed), result);
  return result;
}

export const getHome = (async () => buildPriorityHome());

export const getHomeMore = (async () => {
  const data = await buildHome();
  return { rows: splitHomeRows(data).rest };
});

export const getExplorePage = validated((d) => z.object({ page: z.number().int().min(1).max(500) }).parse(d), async ({ data }) => {
    const r = await tmdb("/discover/movie", {
      sort_by: "popularity.desc",
      include_adult: "false",
      "vote_count.gte": "50",
      page: String(data.page),
    });
    const maxPage = Math.min(r.total_pages ?? 1, 500);
    return {
      items: cards(r.results ?? [], "movie"),
      nextPage: data.page < maxPage ? data.page + 1 : null,
    };
  });

export const getVjMoviesPage = validated((d) =>
    z
      .object({
        vj: z.string().min(1).max(60),
        offset: z.number().int().min(0),
        limit: z.number().int().min(1).max(24).optional(),
      })
      .parse(d),
  async ({ data }) => {
    const limit = data.limit ?? 12;
    const { items: entries, hasMore, total } = getVjCatalog(data.vj, data.offset, limit);
    const items = await resolveLugandaBatch(entries);
    return {
      items,
      nextOffset: hasMore ? data.offset + limit : null,
      total,
    };
  });

export const getCategoryPage = validated((d) =>
    z
      .object({
        slug: z.string().min(1).max(80),
        page: z.number().int().min(1).max(500),
      })
      .parse(d),
  async ({ data }) => {
    const category = getCategoryBySlug(data.slug);
    if (!category) return null;
    const { source } = category;
    if (source.type === "luganda-genre") {
      const limit = 12;
      const state = await scanGenreMatches(source.genreId, data.page * limit);
      const items = state.matches.slice((data.page - 1) * limit, data.page * limit);
      const hasMore = data.page < 500 && (state.matches.length > data.page * limit || !state.done);
      return {
        slug: category.slug,
        title: category.title,
        description: category.description,
        total: state.done ? state.matches.length : null,
        items,
        nextPage: hasMore ? data.page + 1 : null,
      };
    }
    if (source.type === "luganda-all" || source.type === "vj") {
      const limit = 12;
      const offset = (data.page - 1) * limit;
      const vjKey = source.type === "luganda-all" ? "all" : source.vj;
      const { items: entries, hasMore, total } = getVjCatalog(vjKey, offset, limit);
      const items = await resolveLugandaBatch(entries);
      return {
        slug: category.slug,
        title: category.title,
        description: category.description,
        total,
        items,
        nextPage: hasMore ? data.page + 1 : null,
      };
    }
    const r =
      source.type === "tmdb-genre"
        ? await tmdb("/discover/movie", {
            with_genres: String(source.genreId),
            sort_by: "popularity.desc",
            include_adult: "false",
            page: String(data.page),
          })
        : await tmdb(source.path, { page: String(data.page) });
    const maxPage = Math.min(r.total_pages ?? 1, 500);
    const kind = source.type === "tmdb-genre" ? "movie" : source.kind;
    return {
      slug: category.slug,
      title: category.title,
      description: category.description,
      total: typeof r.total_results === "number" ? r.total_results : null,
      items: cards(r.results ?? [], kind),
      nextPage: data.page < maxPage ? data.page + 1 : null,
    };
  });

export const searchMedia = validated((d) => z.object({ q: z.string().max(100) }).parse(d), async ({ data }) => {
    const query = data.q.trim();
    if (!query) return [] as MediaCardData[];

    // Local fuzzy matches supply corrected title/year/VJ searches that TMDB alone cannot make.
    const localMatches = searchLugandaCatalog(query, 24);
    const uniqueEntries = [...new Map(
      localMatches.map(({ movie }) => [catalogKey(movie), movie] as const),
    ).values()].slice(0, 12);
    const [remote, localIndex] = await Promise.all([
      tmdb("/search/multi", { query, include_adult: "false" }),
      resolveEntries(uniqueEntries),
    ]);
    const translated = dedupeAppend([], localMatches.flatMap(({ movie }) => {
      const found = localIndex.get(catalogKey(movie));
      return found ? [{ ...found, lugandaVj: movie.vj }] : [];
    }));
    const remoteCards = splitByVj(cards(remote.results));
    return [...translated, ...dedupeAppend(translated, remoteCards)];
  });

export const getDetail = validated((d) => z.object({ kind: z.enum(["movie", "tv"]), id: z.number().int().positive() }).parse(d), async ({ data }): Promise<MediaDetail> => {
    const r = await tmdb(`/${data.kind}/${data.id}`, { append_to_response: "videos,credits,similar" });
    const base = toCard(r, data.kind);
    if (!base) throw new Error("Movie or series is unavailable");
    const vids: any[] = r.videos?.results ?? [];
    const trailer =
      vids.find((v) => v.site === "YouTube" && v.type === "Trailer" && v.official) ??
      vids.find((v) => v.site === "YouTube" && v.type === "Trailer") ??
      vids.find((v) => v.site === "YouTube");
    const mins = r.runtime ?? r.episode_run_time?.[0];
    return {
      ...base,
      genres: (r.genres ?? []).map((g: any) => g.name),
      runtime: data.kind === "tv" ? `${r.number_of_seasons ?? 0} seasons` : mins ? `${Math.floor(mins / 60)}h ${mins % 60}m` : "",
      tagline: r.tagline ?? "",
      trailerKey: trailer?.key ?? null,
      cast: (r.credits?.cast ?? []).slice(0, 12).map((c: any) => ({
        name: c.name,
        character: c.character ?? "",
        photo: c.profile_path ? `${IMG}w185${c.profile_path}` : null,
      })),
      similar: cards(r.similar?.results ?? [], data.kind).slice(0, 12),
    };
  });
