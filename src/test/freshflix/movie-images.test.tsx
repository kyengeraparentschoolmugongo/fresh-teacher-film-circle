import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import catalog from "@/data/freshflix/luganda-movies.json";
import { movieImageSources } from "@/lib/freshflix/movie-images";
import { getLugandaThumbnail } from "@/lib/freshflix/luganda-movies";
import { useMovieImage } from "@/hooks/freshflix/use-movie-image";

const movie = {
  kind: "movie" as const,
  title: "Pacific Rim",
  year: "2013",
  poster: "https://image.tmdb.org/t/p/w342/poster.jpg",
  backdrop: "https://image.tmdb.org/t/p/w1280/backdrop.jpg",
};
const thumbnail = "https://upload.wikimedia.org/wikipedia/en/f/f3/Pacific_Rim_FilmPoster.jpeg";

describe("Catalog thumbnails", () => {
  it("retains thumbnail fields as the local catalog grows", () => {
    expect(catalog.length).toBeGreaterThanOrEqual(1099);
    expect(catalog.every((entry) => Object.hasOwn(entry, "thumbnail"))).toBe(true);
  });
  it("matches Pacific Rim artwork by title and year", () => {
    expect(getLugandaThumbnail("Pacific Rim", "2013")).toBe(thumbnail);
    expect(getLugandaThumbnail("Pacific Rim", "2018")).toBeNull();
  });
  it("preserves the uploaded Lion King artwork", () => {
    expect(getLugandaThumbnail("The Lion King", "1994")).toBe(
      "https://upload.wikimedia.org/wikipedia/en/3/3d/The_Lion_King_poster.jpg",
    );
    expect(getLugandaThumbnail("The Lion King", "2019")).toBeNull();
  });
});

describe("TMDB-first thumbnail fallback", () => {
  it("tries TMDB before supplied thumbnails", () => {
    expect(movieImageSources(movie)).toEqual([movie.poster, thumbnail]);
    expect(movieImageSources(movie, true)).toEqual([movie.backdrop, movie.poster, thumbnail]);
  });
  it("uses the supplied thumbnail immediately when TMDB artwork is absent", () => {
    expect(movieImageSources({ ...movie, poster: null, backdrop: null })).toEqual([thumbnail]);
  });
  it("does not use a movie thumbnail for a TV show with the same name", () => {
    expect(movieImageSources({ ...movie, kind: "tv", poster: null })).toEqual([]);
  });
  it("advances on failures and stops after every source fails", () => {
    const { result } = renderHook(() => useMovieImage(movie, true));
    expect(result.current.src).toBe(movie.backdrop);
    act(() => result.current.onError());
    expect(result.current.src).toBe(movie.poster);
    act(() => result.current.onError());
    expect(result.current.src).toBe(thumbnail);
    act(() => result.current.onLoad());
    expect(result.current.loaded).toBe(true);
    act(() => result.current.onError());
    expect(result.current.src).toBeNull();
    expect(result.current.loaded).toBe(false);
  });
  it("resets failed sources when the selected movie changes", () => {
    const { result, rerender } = renderHook(({ data }) => useMovieImage(data), { initialProps: { data: movie } });
    act(() => result.current.onError());
    act(() => result.current.onError());
    expect(result.current.src).toBeNull();
    rerender({ data: { ...movie, title: "Another film", poster: "https://image.tmdb.org/t/p/w342/new.jpg" } });
    expect(result.current.src).toBe("https://image.tmdb.org/t/p/w342/new.jpg");
    expect(result.current.loaded).toBe(false);
  });
});