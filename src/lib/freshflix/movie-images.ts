import { getLugandaThumbnail } from "./luganda-movies";

export function movieImageSources(movie: {
  kind: "movie" | "tv";
  title: string;
  year: string;
  poster: string | null;
  backdrop: string | null;
}, landscape = false): string[] {
  const thumbnail = movie.kind === "movie" ? getLugandaThumbnail(movie.title, movie.year) : null;
  const candidates = landscape ? [movie.backdrop, movie.poster, thumbnail] : [movie.poster, thumbnail];
  return [...new Set(candidates.filter((src): src is string => Boolean(src)))];
}