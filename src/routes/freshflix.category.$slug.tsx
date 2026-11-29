import { freshflixHead } from "@/lib/freshflix/page-meta";
import { absoluteUrl } from "@/lib/site";
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { infiniteQueryOptions, useSuspenseInfiniteQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, ChevronRight } from "lucide-react";
import { useInfiniteQuery } from "@tanstack/react-query";
import type { CategoryDef } from "@/lib/freshflix/categories";
import { getCategoryPage } from "@/lib/freshflix/movie-api";
import { getCategoryBySlug, getSuggestedCategories } from "@/lib/freshflix/categories";
import { dedupeAppend, mediaKey } from "@/lib/freshflix/media-browsing";
import { LandscapeCard } from "@/components/freshflix/LandscapeCard";
import { FeedStatus, GridSkeleton, LoadMoreError, useEmptyStreak, useScrollSentinel } from "@/components/freshflix/HomeInfiniteGrid";
import { AdSenseBanner } from "@/components/freshflix/AdSenseBanner";
import { jsonLd } from "@/lib/freshflix/seo";

const categoryQuery = (slug: string) =>
  infiniteQueryOptions({
    queryKey: ["category", slug],
    queryFn: ({ pageParam }) => getCategoryPage({ data: { slug, page: pageParam } }),
    initialPageParam: 1,
    getNextPageParam: (last) => last?.nextPage ?? undefined,
    staleTime: 600_000,
  });

export const Route = createFileRoute("/freshflix/category/$slug")({
  staticData: { sitemap: true },
  loader: async ({ params, context }) => {
    const category = getCategoryBySlug(params.slug);
    if (!category) throw notFound();
    const data = await context.queryClient.ensureInfiniteQueryData(categoryQuery(category.slug));
    const first = data.pages[0];
    if (!first) throw notFound();
    return {
      title: category.title,
      seoTitle: category.group === "vj" ? `${category.title} Luganda translated movies` : category.title,
      description: category.description,
      coverImage: first.items.find((m) => m.backdrop)?.backdrop ?? null,
    };
  },
  head: ({ loaderData, params }) => {
    const title = loaderData ? `${loaderData.seoTitle} — FRESHFLIX` : "Category — FRESHFLIX";
    const url = `/freshflix/category/${params.slug}`;
    const description =
      loaderData?.description ?? "Browse movies and TV shows by category on FRESHFLIX.";
    return {
      ...freshflixHead({ path: url, title, description, image: loaderData?.coverImage ?? null }),
      scripts: [{ type: "application/ld+json", children: jsonLd({ "@context": "https://schema.org", "@type": "CollectionPage", name: title, description, url: absoluteUrl(url) }) }],
    };
  },
  component: CategoryPage,
  errorComponent: ({ error }) => (
    <div className="px-4 py-28 text-center text-muted-foreground sm:px-10" role="alert">
      {error instanceof Error ? error.message : "Could not load this category."}
    </div>
  ),
  notFoundComponent: () => (
    <div className="px-4 py-28 text-center sm:px-10">
      <h1 className="font-display text-3xl text-foreground">Category not found</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Explore another category or head back to the home page.
      </p>
      <Link to="/freshflix" className="btn-primary mt-6">
        Back to Home
      </Link>
    </div>
  ),
});

function CategoryPage() {
  const { slug } = Route.useParams();
  const category = getCategoryBySlug(slug);
  const { data, fetchNextPage, hasNextPage, isFetchingNextPage, isFetchNextPageError } = useSuspenseInfiniteQuery(
    categoryQuery(category?.slug ?? slug),
  );

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [slug]);

  const items = useMemo(
    () => dedupeAppend([], data.pages.flatMap((p) => p?.items ?? [])),
    [data],
  );

  const firstPage = data.pages[0];
  const total = firstPage?.total ?? category?.count ?? null;

  // Backfill short first screens, but stop after a few pages that add nothing.
  const emptyStreak = useEmptyStreak(data.pages.length, items.length);
  useEffect(() => {
    if (!isFetchNextPageError && !isFetchingNextPage && hasNextPage && items.length < 8 && emptyStreak < 3) {
      void fetchNextPage();
    }
  }, [fetchNextPage, hasNextPage, isFetchingNextPage, items.length, emptyStreak, isFetchNextPageError]);

  const finished = !isFetchingNextPage && (!hasNextPage || (emptyStreak >= 3 && items.length < 8));
  const [showMore, setShowMore] = useState(false);
  useEffect(() => setShowMore(false), [slug]);
  const moreRef = useScrollSentinel(finished && !showMore, () => setShowMore(true));

  const sentinelRef = useScrollSentinel(Boolean(hasNextPage) && !isFetchingNextPage && !isFetchNextPageError, () => {
    void fetchNextPage();
  });

  const suggestions = useMemo(
    () => getSuggestedCategories(category?.slug ?? slug, 200),
    [category?.slug, slug],
  );

  if (!category) return null;

  return (
    <div className="px-4 pb-20 pt-24 sm:px-10">
      <Link
        to="/freshflix"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to Home
      </Link>

      <header className="mt-4 flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h1 className="font-display text-3xl text-foreground sm:text-5xl">{category.title}</h1>
          <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-muted-foreground">{category.description}</p>
        </div>
        {total !== null && (
          <p className="text-xs font-medium text-muted-foreground">
            {total.toLocaleString()} titles
          </p>
        )}
      </header>

      <section className="mt-8" aria-label={`${category.title} titles`}>
        <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 lg:grid-cols-4">
          {items.map((m, i) => (
            <div key={mediaKey(m)} className="contents">
              {i === 8 && <div className="col-span-full"><AdSenseBanner key={slug} unit="catalog" /></div>}
              <div className="feed-cell min-w-0"><LandscapeCard m={m} grid /></div>
            </div>
          ))}
          {isFetchingNextPage && <GridSkeleton count={4} />}
        </div>
        {isFetchNextPageError && <LoadMoreError onRetry={() => void fetchNextPage()} />}
        <FeedStatus count={items.length} />
        {hasNextPage && !finished && <div ref={sentinelRef} className="h-10" aria-hidden="true" />}
      </section>

      {finished && (
        <p className="mt-6 border-t border-border pt-6 text-center text-sm text-muted-foreground" role="status">
          {items.length === 0
            ? "No titles here yet."
            : `Showing all ${items.length.toLocaleString()} ${items.length === 1 ? "title" : "titles"} in ${category.title}`}
        </p>
      )}
      {finished && !showMore && <div ref={moreRef} className="h-px" aria-hidden="true" />}
      {finished && showMore && (
        <ContinuationFeed key={category.slug} categories={suggestions} />
      )}
    </div>
  );
}
/** After a category ends, keep scrolling into the next categories (translated first). */
function ContinuationFeed({ categories }: { categories: CategoryDef[] }) {
  const [visible, setVisible] = useState(1);
  return (
    <>
      {categories.slice(0, visible).map((cat, i) => (
        <ContinuationSection
          key={cat.slug}
          category={cat}
          active={i === visible - 1}
          onDone={() => setVisible((v) => Math.max(v, i + 2))}
        />
      ))}
    </>
  );
}

function ContinuationSection({
  category,
  active,
  onDone,
}: {
  category: CategoryDef;
  active: boolean;
  onDone: () => void;
}) {
  const { data, fetchNextPage, hasNextPage, isFetchingNextPage, isPending, isError, isFetchNextPageError, refetch } =
    useInfiniteQuery(categoryQuery(category.slug));
  const [skipped, setSkipped] = useState(false);
  const items = useMemo(
    () => dedupeAppend([], data?.pages.flatMap((p) => p?.items ?? []) ?? []),
    [data],
  );
  const finished = skipped || (!isPending && !isError && !hasNextPage && !isFetchingNextPage);
  useEffect(() => {
    if (active && finished) onDone();
  }, [active, finished, onDone]);
  const sentinelRef = useScrollSentinel(
    active && Boolean(hasNextPage) && !isFetchingNextPage && !isError,
    () => void fetchNextPage(),
  );
  if (skipped && items.length === 0) return null;
  if (!isPending && !isError && items.length === 0) return null;
  return (
    <section className="mt-12 border-t border-border pt-8" aria-label={`${category.title} titles`}>
      <div className="mb-5 grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3">
        <h2 className="truncate font-display text-2xl text-foreground">{category.title}</h2>
        <Link
          to="/freshflix/category/$slug"
          params={{ slug: category.slug }}
          className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-primary"
        >
          Open <ChevronRight className="h-4 w-4" />
        </Link>
      </div>
      <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 lg:grid-cols-4">
        {items.map((m) => (
          <div key={mediaKey(m)} className="feed-cell min-w-0"><LandscapeCard m={m} grid /></div>
        ))}
        {(isPending || isFetchingNextPage) && <GridSkeleton count={4} />}
      </div>
      {isError && !skipped && (
        <div className="mt-4 flex flex-col items-center gap-2">
          <LoadMoreError onRetry={() => void (isFetchNextPageError ? fetchNextPage() : refetch())} />
          <button type="button" onClick={() => setSkipped(true)} className="text-xs text-muted-foreground hover:underline">
            Skip to next category
          </button>
        </div>
      )}
      <div ref={sentinelRef} className="h-10" aria-hidden="true" />
    </section>
  );
}
