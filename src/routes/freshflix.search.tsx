import { mediaKey, searchResultGroups } from "@/lib/freshflix/media-browsing";
import { freshflixHead } from "@/lib/freshflix/page-meta";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { searchMedia } from "@/lib/freshflix/movie-api";
import { MediaCard } from "@/components/freshflix/MediaCard";
import { AdSenseBanner } from "@/components/freshflix/AdSenseBanner";

export const Route = createFileRoute("/freshflix/search")({
  staticData: { sitemap: false },
  validateSearch: (s: Record<string, unknown>) => ({ q: typeof s["q"] === "string" ? s["q"] : "" }),
  head: () => freshflixHead({ path: "/freshflix/search", title: "Search movies & series — FRESHFLIX", description: "Find movies, Luganda translations, TV series and trailers on Freshflix.", noindex: true }),
  component: SearchPage,
});

function SearchPage() {
  const { q } = Route.useSearch();
  const navigate = useNavigate({ from: "/freshflix/search" });
  const [text, setText] = useState(q);
  useEffect(() => {
    const t = setTimeout(() => { if (text !== q) navigate({ search: { q: text }, replace: true }); }, 350);
    return () => clearTimeout(t);
  }, [text, q, navigate]);
  const { data = [], isFetching, isError } = useQuery({ queryKey: ["search", q], queryFn: () => searchMedia({ data: { q } }), enabled: q.trim().length > 0 });
  const hasQuery = q.trim().length > 0;
  const groups = searchResultGroups(data);
  return (
    <div className="px-5 pb-20 pt-28 sm:px-10">
      <h1 className="font-display text-4xl text-foreground">Search</h1>
      <label className="search-field mt-6">
        <Search className="h-5 w-5 text-muted-foreground" />
        <input autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="Movies, series…" className="w-full bg-transparent text-lg text-foreground outline-none placeholder:text-muted-foreground" />
      </label>
      {hasQuery && isFetching && <p role="status" className="mt-8 text-muted-foreground">Searching…</p>}
      {hasQuery && isError && !isFetching && <p role="alert" className="mt-8 text-muted-foreground">Search is unavailable. Please try again.</p>}
      {hasQuery && !isFetching && !isError && <div aria-live="polite">
        {groups.map((group, index) => (
          <section key={group.title} className="mt-10" aria-labelledby={`search-group-${index}`}>
            <h2 id={`search-group-${index}`} className="mb-4 font-display text-xl text-foreground">{group.title} <span className="font-sans text-sm text-muted-foreground">({group.items.length})</span></h2>
            {group.items.length > 0 ? (
              <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] [&>a]:w-full">
                {group.items.map((m) => <MediaCard key={mediaKey(m)} m={m} />)}
              </div>
            ) : (
              <p className="text-muted-foreground">{index === 0 ? "No translated movie available for this search." : `No untranslated movies or trailers found for “${q}”.`}</p>
            )}
          </section>
        ))}
      </div>}
      {data.length > 0 && <AdSenseBanner key={q} unit="catalog" />}
    </div>
  );
}
