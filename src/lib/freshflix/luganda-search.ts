import MiniSearch from "minisearch";
import rawMovies from "@/data/freshflix/luganda-movies.json";
import {
  baseVjName,
  cleanLugandaTitle,
  type LugandaMovie,
} from "./luganda-movies";

const movies = rawMovies as LugandaMovie[];

type IndexedMovie = {
  id: number;
  title: string;
  vj: string;
  year: string;
};

export type LugandaSearchMatch = {
  movie: LugandaMovie;
  score: number;
  vjMatched: boolean;
};

const stopWords = new Set(["a", "an", "and", "by", "for", "in", "of", "the", "with"]);

export function movieSearchTokens(value: string): string[] {
  const normalized = value
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[_-]/g, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return normalized.match(/[a-z0-9]+/g) ?? [];
}

let index: MiniSearch<IndexedMovie> | undefined;

function getIndex() {
  if (index) return index;
  index = new MiniSearch<IndexedMovie>({
    fields: ["title", "vj", "year"],
    tokenize: movieSearchTokens,
    processTerm: (term) => term,
  });
  index.addAll(
    movies.map((movie, id) => ({
      id,
      title: cleanLugandaTitle(movie.title),
      vj: baseVjName(movie.vj),
      year: String(movie.year),
    })),
  );
  return index;
}

/** Instant, forgiving matching over the translated catalog; no network is involved. */
export function searchLugandaCatalog(query: string, limit = 8): LugandaSearchMatch[] {
  const terms = movieSearchTokens(query).filter((term) => !stopWords.has(term));
  if (!terms.length) return [];
  const normalized = terms.join(" ");
  const options = {
    combineWith: "AND" as const,
    prefix: (term: string) => term.length >= 3 && !/^\d+$/.test(term),
    fuzzy: (term: string) => (term.length >= 5 && !/\d/.test(term) ? 0.2 : false),
    boost: { title: 3, vj: 2, year: 1 },
  };
  let matches = getIndex().search(normalized, options);
  // A multi-word query with one unknown word should still retain useful partial matches.
  if (!matches.length && terms.length > 1) {
    matches = getIndex().search(normalized, { ...options, combineWith: "OR" });
  }
  return matches.slice(0, Math.max(1, Math.min(limit, 50))).flatMap((match) => {
    const movie = movies[Number(match.id)];
    if (!movie) return [];
    const vjMatched = Object.values(match.match).some((fields) => fields.includes("vj"));
    return [{ movie, score: match.score, vjMatched }];
  });
}

/** Returns a translator only when a VJ field match points to one unambiguous name. */
export function getVjIntent(query: string): string | null {
  const names = new Set(
    searchLugandaCatalog(query, 16)
      .filter((match) => match.vjMatched)
      .map((match) => baseVjName(match.movie.vj)),
  );
  return names.size === 1 ? (names.values().next().value ?? null) : null;
}
