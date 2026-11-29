import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { ArrowRight, Clock, Film, Search, TrendingUp, X } from "lucide-react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Dialog, DialogDescription, DialogOverlay, DialogPortal, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/freshflix/ui/button";
import { searchMedia } from "@/lib/freshflix/movie-api";
import type { MediaCardData } from "@/lib/freshflix/tmdb.functions";
import { releaseSearch } from "@/lib/freshflix/media-browsing";
import {
  cleanLugandaTitle,
  normalizeMovieTitle,
  type LugandaMovie,
} from "@/lib/freshflix/luganda-movies";
import { searchLugandaCatalog } from "@/lib/freshflix/luganda-search";
import {
  clearFreshflixRecentSearches,
  FRESHFLIX_POPULAR_SEARCHES,
  readFreshflixRecentSearches,
  rememberFreshflixSearch,
} from "@/lib/freshflix/search-history";

type QuickOption = {
  key: string;
  label: string;
  meta: string;
  search: string;
  recent?: boolean;
  movie?: LugandaMovie;
  media?: MediaCardData;
};

export function mediaForLugandaMovie(movie: LugandaMovie, items: MediaCardData[]) {
  const title = normalizeMovieTitle(movie.title);
  return items.find((item) => {
    if (item.kind !== "movie" || normalizeMovieTitle(item.title) !== title) return false;
    if (item.year && item.year !== String(movie.year)) return false;
    if (item.lugandaVj && item.lugandaVj !== movie.vj) return false;
    return true;
  });
}

export function QuickSearch({ open, onOpenChange, triggerRef }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [input, setInput] = useState("");
  const [remoteQuery, setRemoteQuery] = useState("");
  const [recent, setRecent] = useState<string[]>([]);
  const [active, setActive] = useState(-1);
  const query = input.trim();
  const localMatches = useMemo(() => searchLugandaCatalog(query, 5), [query]);
  const { data: remote = [], isFetching, isError } = useQuery({
    queryKey: ["freshflix-quick-search", remoteQuery],
    queryFn: () => searchMedia({ data: { q: remoteQuery } }),
    enabled: open && remoteQuery.length >= 2,
    staleTime: 60_000,
  });

  useEffect(() => {
    if (!open) return;
    setInput("");
    setRemoteQuery("");
    setRecent(readFreshflixRecentSearches());
    setActive(-1);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => setRemoteQuery(query), 220);
    return () => clearTimeout(timer);
  }, [open, query]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = target?.isContentEditable || target?.tagName === "INPUT" || target?.tagName === "TEXTAREA" || target?.tagName === "SELECT";
      const shortcut = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k";
      if (!shortcut && (event.key !== "/" || typing || event.metaKey || event.ctrlKey || event.altKey)) return;
      event.preventDefault();
      onOpenChange(true);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onOpenChange]);

  const options = useMemo<QuickOption[]>(() => {
    if (!query) {
      const values = [...recent, ...FRESHFLIX_POPULAR_SEARCHES.filter((item) => !recent.some((recentItem) => recentItem.toLowerCase() === item.toLowerCase()))];
      return values.map((value) => ({
        key: `search-${value}`,
        label: value,
        meta: recent.includes(value) ? "Recent search" : "Popular search",
        search: value,
        recent: recent.includes(value),
      }));
    }
    const local = localMatches.map(({ movie }) => {
      const media = mediaForLugandaMovie(movie, remote);
      return {
        key: `local-${movie.href}-${movie.vj}`,
        label: cleanLugandaTitle(movie.title),
        meta: `${movie.vj} · ${movie.year}${media ? " · Open movie" : ""}`,
        search: cleanLugandaTitle(movie.title),
        movie,
        ...(media ? { media } : {}),
      };
    });
    const localTitles = new Set(localMatches.map(({ movie }) => `${normalizeMovieTitle(movie.title)}-${movie.year}`));
    const extras = remote
      .filter((item) => !localTitles.has(`${normalizeMovieTitle(item.title)}-${item.year}`))
      .slice(0, Math.max(0, 7 - local.length))
      .map((media) => ({
        key: `remote-${media.kind}-${media.id}-${media.lugandaVj ?? ""}`,
        label: media.title,
        meta: `${media.kind === "tv" ? "Series" : "Film"}${media.year ? ` · ${media.year}` : ""}`,
        search: media.title,
        media,
      }));
    return [...local, ...extras];
  }, [localMatches, query, recent, remote]);

  useEffect(() => {
    if (active >= 0) document.getElementById(`freshflix-quick-option-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const viewAll = (value = query) => {
    if (value.trim()) setRecent(rememberFreshflixSearch(value));
    onOpenChange(false);
    void router.navigate({ to: "/freshflix/search", search: { q: value.trim() } });
  };

  const openMedia = (media: MediaCardData) => {
    if (query) setRecent(rememberFreshflixSearch(query));
    onOpenChange(false);
    if (media.kind === "tv") {
      void router.navigate({ to: "/freshflix/tv/$id", params: { id: String(media.id) } });
    } else {
      void router.navigate({ to: "/freshflix/movie/$id", params: { id: String(media.id) }, search: releaseSearch(media) });
    }
  };

  const choose = (option: QuickOption) => {
    if (option.media) openMedia(option.media);
    else if (option.movie) viewAll(option.search);
    else {
      setInput(option.search);
      setActive(-1);
      inputRef.current?.focus();
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPortal>
        <DialogOverlay className="z-[2200]" />
        <DialogPrimitive.Content
          className="fixed left-[50%] top-[50%] z-[2200] flex max-h-[85dvh] w-[calc(100%-2rem)] max-w-2xl translate-x-[-50%] translate-y-[-50%] flex-col gap-0 overflow-hidden rounded-2xl border border-border bg-background shadow-lg duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95"
          onOpenAutoFocus={(event) => { event.preventDefault(); inputRef.current?.focus(); }}
          onCloseAutoFocus={(event) => { event.preventDefault(); triggerRef.current?.focus(); }}
        >
          <DialogPrimitive.Close asChild>
            <Button type="button" variant="ghost" size="icon" aria-label="Close search" className="absolute right-4 top-4 z-10"><X /></Button>
          </DialogPrimitive.Close>
        <div className="border-b border-border px-5 pb-4 pr-12 pt-5 sm:px-6">
          <DialogTitle className="font-display text-2xl text-foreground">Search FreshFlix</DialogTitle>
          <DialogDescription className="mt-1">Titles, series, years and Luganda translators — spelling need not be exact.</DialogDescription>
        </div>
        <form
          role="search"
          className="search-field mx-5 mt-5 shrink-0 sm:mx-6"
          onSubmit={(event) => { event.preventDefault(); viewAll(); }}
        >
          <Search aria-hidden="true" className="h-5 w-5 shrink-0 text-muted-foreground" />
          <input
            ref={inputRef}
            value={input}
            type="search"
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="search"
            placeholder="Try “junor” or “terminater”…"
            aria-label="Quick search FreshFlix"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={options.length > 0}
            aria-controls="freshflix-quick-options"
            aria-activedescendant={active >= 0 ? `freshflix-quick-option-${active}` : undefined}
            className="min-w-0 flex-1 bg-transparent text-lg text-foreground outline-none placeholder:text-muted-foreground"
            onChange={(event) => { setInput(event.target.value); setActive(-1); }}
            onKeyDown={(event) => {
              if ((event.key === "ArrowDown" || event.key === "ArrowUp") && options.length > 0) {
                event.preventDefault();
                setActive((previous) => event.key === "ArrowDown" ? (previous + 1) % options.length : (previous <= 0 ? options.length - 1 : previous - 1));
              }
              if (event.key === "Enter" && active >= 0) {
                event.preventDefault();
                const option = options[active];
                if (option) choose(option);
              } else if (event.key === "Enter") {
                event.preventDefault();
                viewAll();
              }
            }}
          />
          {input && <Button type="button" variant="ghost" size="icon" aria-label="Clear quick search" onClick={() => { setInput(""); setActive(-1); inputRef.current?.focus(); }}>×</Button>}
        </form>

        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3 pt-4 sm:px-4">
          <div className="flex min-h-8 items-center justify-between px-3 text-xs font-semibold uppercase text-muted-foreground">
            <span>{query ? "Suggestions" : "Recent & popular searches"}</span>
            {!query && recent.length > 0 && <Button type="button" variant="link" className="h-8 px-2 text-xs" onClick={() => { clearFreshflixRecentSearches(); setRecent([]); }}>Clear recent</Button>}
          </div>
          <div role="status" aria-live="polite" className="min-h-6 px-3 pb-1 text-sm text-muted-foreground">
            {query && isFetching && (localMatches.length ? "Instant translated matches shown. Finding more…" : "Searching…")}
            {query && isError && !isFetching && (localMatches.length ? "More movie results are unavailable; translated matches still work." : "Search is unavailable. Please try again.")}
            {query && !isFetching && !isError && options.length === 0 && remoteQuery === query && `No matches for “${query}”. Try a shorter title or a VJ name.`}
          </div>
          <div id="freshflix-quick-options" role="listbox" aria-label={query ? "Movie suggestions" : "Suggested searches"} aria-busy={isFetching}>
            {options.map((option, index) => (
              <Button
                key={option.key}
                type="button"
                variant="ghost"
                role="option"
                id={`freshflix-quick-option-${index}`}
                aria-selected={active === index}
                className={`h-auto min-h-14 w-full justify-start gap-3 whitespace-normal rounded-xl px-3 py-2 text-left ${active === index ? "bg-secondary" : ""}`}
                onClick={() => choose(option)}
              >
                {option.movie || option.media ? <Film aria-hidden="true" className="shrink-0 text-primary" /> : option.recent ? <Clock aria-hidden="true" className="shrink-0 text-primary" /> : <TrendingUp aria-hidden="true" className="shrink-0 text-primary" />}
                <span className="min-w-0 flex-1">
                  <strong className="block break-words font-semibold text-foreground">{option.label}</strong>
                  <small className="mt-0.5 block text-xs text-muted-foreground">{option.meta}</small>
                </span>
                <ArrowRight aria-hidden="true" className="shrink-0 text-muted-foreground" />
              </Button>
            ))}
          </div>
        </div>
        <div className="shrink-0 border-t border-border p-3">
          <Button type="button" variant="ghost" className="w-full justify-between rounded-xl" onClick={() => viewAll()}>
            {query ? `See all results for “${query}”` : "Browse full search"}<ArrowRight aria-hidden="true" />
          </Button>
        </div>
        </DialogPrimitive.Content>
      </DialogPortal>
    </Dialog>
  );
}
