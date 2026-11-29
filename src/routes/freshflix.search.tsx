import { mediaKey, searchResultGroups } from "@/lib/freshflix/media-browsing";
import { freshflixHead } from "@/lib/freshflix/page-meta";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { Clock, Search, TrendingUp, X } from "lucide-react";
import { searchMedia } from "@/lib/freshflix/movie-api";
import { MediaCard } from "@/components/freshflix/MediaCard";
import { AdSenseBanner } from "@/components/freshflix/AdSenseBanner";
import { Button } from "@/components/freshflix/ui/button";
import { getVjIntent, searchLugandaCatalog } from "@/lib/freshflix/luganda-search";
import { cleanLugandaTitle } from "@/lib/freshflix/luganda-movies";
import {
  clearFreshflixRecentSearches,
  FRESHFLIX_POPULAR_SEARCHES,
  readFreshflixRecentSearches,
  rememberFreshflixSearch,
} from "@/lib/freshflix/search-history";

export const Route = createFileRoute("/freshflix/search")({
  staticData: { sitemap: false },
  validateSearch: (s: Record<string, unknown>) => ({ q: typeof s["q"] === "string" ? s["q"] : "" }),
  head: () => freshflixHead({ path: "/freshflix/search", title: "Search movies & series — FRESHFLIX", description: "Find movies, Luganda translations, TV series and trailers on Freshflix with fuzzy title and VJ search.", noindex: true }),
  component: SearchPage,
});

function SearchPage() {
  const { q } = Route.useSearch();
  const navigate = useNavigate({ from: "/freshflix/search" });
  const [text, setText] = useState(q);
  const [recent, setRecent] = useState<string[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const query = q.trim();
  const hasQuery = query.length > 0;
  const localMatches = useMemo(() => searchLugandaCatalog(query, 6), [query]);
  const vjIntent = useMemo(() => getVjIntent(query), [query]);
  const { data = [], isFetching, isError } = useQuery({
    queryKey: ["freshflix-search", query],
    queryFn: () => searchMedia({ data: { q: query } }),
    enabled: hasQuery,
    staleTime: 60_000,
  });

  useEffect(() => { setRecent(readFreshflixRecentSearches()); }, []);
  useEffect(() => { setText(q); }, [q]);
  useEffect(() => {
    const value = text.trim();
    if (value === query) return;
    const timer = setTimeout(() => void navigate({ search: { q: value }, replace: true }), 250);
    return () => clearTimeout(timer);
  }, [text, query, navigate]);
  useEffect(() => {
    if (!query || data.length === 0) return;
    const timer = setTimeout(() => setRecent(rememberFreshflixSearch(query)), 1200);
    return () => clearTimeout(timer);
  }, [query, data.length]);

  const submit = (value: string) => {
    const next = value.trim();
    setText(next);
    if (next) setRecent(rememberFreshflixSearch(next));
    void navigate({ search: { q: next } });
  };
  const clearRecent = () => { clearFreshflixRecentSearches(); setRecent([]); };
  const groups = searchResultGroups(data, vjIntent);

  return (
    <div className="px-5 pb-20 pt-28 sm:px-10">
      <h1 className="font-display text-4xl text-foreground">Search</h1>
      <p className="mt-2 text-sm text-muted-foreground">Find movies, series and Luganda translators — even with a partial or misspelled name.</p>
      <form
        role="search"
        className="search-field mt-6"
        onSubmit={(event) => { event.preventDefault(); submit(text); }}
      >
        <Search className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <input
          ref={inputRef}
          autoFocus
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          spellCheck={false}
          aria-label="Search FreshFlix movies, series and VJs"
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Escape") submit(""); }}
          placeholder="Movies, series, VJs…"
          className="min-w-0 flex-1 bg-transparent text-lg text-foreground outline-none placeholder:text-muted-foreground"
        />
        {text && <Button type="button" variant="ghost" size="icon" aria-label="Clear search" onClick={() => { submit(""); inputRef.current?.focus(); }}><X /></Button>}
      </form>

      {!hasQuery && (
        <div className="mt-8 space-y-8">
          {recent.length > 0 && (
            <section aria-labelledby="freshflix-recent-searches">
              <div className="mb-3 flex items-center justify-between gap-3">
                <h2 id="freshflix-recent-searches" className="font-display text-xl text-foreground">Recent searches</h2>
                <Button type="button" variant="link" onClick={clearRecent}>Clear</Button>
              </div>
              <div className="flex flex-wrap gap-2">
                {recent.map((value) => <Button key={value} type="button" variant="secondary" className="h-auto min-h-11 rounded-full px-4 py-2" onClick={() => submit(value)}><Clock aria-hidden="true" />{value}</Button>)}
              </div>
            </section>
          )}
          <section aria-labelledby="freshflix-popular-searches">
            <h2 id="freshflix-popular-searches" className="mb-3 font-display text-xl text-foreground">Popular genres & VJs</h2>
            <div className="flex flex-wrap gap-2">
              {FRESHFLIX_POPULAR_SEARCHES.map((value) => <Button key={value} type="button" variant="secondary" className="h-auto min-h-11 rounded-full px-4 py-2" onClick={() => submit(value)}><TrendingUp aria-hidden="true" />{value}</Button>)}
            </div>
          </section>
        </div>
      )}

      {hasQuery && (isFetching || isError) && localMatches.length > 0 && (
        <section className="mt-8" aria-labelledby="instant-translated-matches">
          <h2 id="instant-translated-matches" className="mb-3 font-display text-xl text-foreground">Instant translated matches</h2>
          <div className="flex flex-wrap gap-2">
            {localMatches.map(({ movie }) => (
              <Button key={`${movie.href}-${movie.vj}`} type="button" variant="secondary" className="h-auto min-h-11 max-w-full justify-start whitespace-normal rounded-xl px-4 py-2 text-left" onClick={() => submit(cleanLugandaTitle(movie.title))}>
                <span className="min-w-0"><strong className="block break-words">{cleanLugandaTitle(movie.title)}</strong><small className="block text-xs text-muted-foreground">{movie.vj} · {movie.year}</small></span>
              </Button>
            ))}
          </div>
        </section>
      )}

      {hasQuery && isFetching && <p role="status" className="mt-8 text-muted-foreground">Finding more movies and trailers…</p>}
      {hasQuery && isError && !isFetching && <p role="alert" className="mt-8 text-muted-foreground">More movie results are unavailable. Try an instant translated match or search again.</p>}
      {hasQuery && !isFetching && !isError && (
        <div aria-live="polite">
          {groups.map((group, index) => (
            <section key={group.title} className="mt-10" aria-labelledby={`search-group-${index}`}>
              <h2 id={`search-group-${index}`} className="mb-4 font-display text-xl text-foreground">{group.title} <span className="font-sans text-sm text-muted-foreground">({group.items.length})</span></h2>
              {group.items.length > 0 ? (
                <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] [&>a]:w-full">
                  {group.items.map((m) => <MediaCard key={mediaKey(m)} m={m} />)}
                </div>
              ) : (
                <p className="text-muted-foreground">
                  {index === groups.length - 1
                    ? `No untranslated movies or trailers found for “${query}”.`
                    : index === 0 && vjIntent
                      ? `No translated movie by ${vjIntent} was found for this search.`
                      : "No other translated movies available for this search."}
                </p>
              )}
            </section>
          ))}
        </div>
      )}
      {data.length > 0 && <AdSenseBanner key={query} unit="catalog" />}
    </div>
  );
}
