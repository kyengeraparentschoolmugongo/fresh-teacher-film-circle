<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Imported application
- Preserve the original repository's React routes, shared library layout, catalogs, and reader logic; captures serve only as comparison references so behavior remains faithful.
- Keep the target TanStack versions and runtime bootstrap; the imported application must remain deployable on this project's hosting.
- Transfer imported media into this project's asset storage and rewrite its pointers; source-project media URLs do not belong to this project.
- Preserve public document catalog and external viewer services without introducing a database or authentication; the source is a public static resource library.

## Freshflix (Entertainment) integration
- Freshflix lives under the `/freshflix` route namespace (`src/routes/freshflix*.tsx`, code in `*/freshflix/` folders) so its routes never collide with the Library's.
- `__root.tsx` skips `LibraryShell` on `/freshflix` and always renders `AppBottomNav`; the Library/Entertainment tab bar is the only cross-app navigation.
- Mount `WhatsAppChat` once in the root outside `LibraryShell`; keep Freshflix's back-to-top button above it. Why: chat remains available across both namespaces without duplicate dialogs or overlapping controls.
- Freshflix styles are scoped by `html[data-app="freshflix"]`; its layout mutes Library-only stylesheets while open because Library route CSS lingers after client navigation.
- Movie data needs the server-only `TMDB_API_KEY` secret; never expose it to the client.
- Freshflix home: `getHome` builds only priority shelves (Luganda, first 4 non-empty VJs, Trending) via `buildPriorityHome`, never the full `buildHome`; `getHomeMore` builds the rest on scroll. Card backdrops use TMDB w780 with a w300 srcSet; only the hero upgrades to w1280. Why: resolving the whole catalog first kept skeletons up for seconds on cold cache.
- Navigation feedback: `RouteProgressBar` (root) and the tab bar's `data-pending` read router pending state; slow routes add a `pendingComponent` skeleton. Why: Freshflix home waits on TMDB data and looked frozen.
- Freshflix video loading reuses `LogoLoader` with an optional image source and its delayed feedback hook through `VideoLoader`, replacing Vidstack's buffering indicator; Library keeps the default crest while Freshflix supplies its own mark, and playback readiness, pause, end and errors clear it. Why: share spinner behavior without conflating the two app identities or blocking player controls.
- Freshflix's video loader uses a dedicated transparent, ring-free mark rather than its favicon/share artwork. Why: the shared `LogoLoader` already supplies the animated tricolour ring.
- MoviePlayer reports delayed YouTube loading non-destructively to DetailPage for an external link; clear the hint on readiness, pause, end, error, source changes and unmount, and reserve onError for provider errors. Why: elapsed time cannot distinguish a restricted embed from a slow connection, and MP4 playback stays unaffected.
- Build missing-media external links in browser-safe config helpers and show movie request channels in a shared dialog; email and WhatsApp carry title/year while calls use tel links. Why: static hosting supports these actions without a backend and phone calls cannot carry message bodies.

## GitHub Pages publishing
- The live site is fresh-teacher.github.io, built by `.github/workflows/deploy-pages.yml` (`bun run build:pages`, static prerender + 404.html app shell). Why: GitHub Pages has no server.
- Freshflix callers import `src/lib/freshflix/movie-api.ts`, never `tmdb.functions.ts`; logic lives in `movie-catalog.ts`. With `VITE_MOVIE_DATA_ORIGIN` set (Pages build) it reads TMDB through the published app's `/api/public/movie-data` proxy. Why: keeps the TMDB key server-side while the static site still loads movies.
- Library and Freshflix share one AdSense script; each loader skips if `ft-adsense` or `freshflix-adsense` exists. Why: loading adsbygoogle.js twice breaks ad requests.

- Freshflix leaf routes use `freshflix/page-meta.ts` for absolute canonicals, social tags and branded fallbacks; root shell selects favicon links by namespace. Why: isolate entertainment identity without duplicate icons or Library metadata changes.
- Freshflix category pages are in `sitemap.xml`; `src/data/freshflix/category-slugs.json` mirrors `getAllCategories()` for `scripts/github-pages-config.ts` and a test keeps them equal. Why: the Pages build refuses sitemap URLs without a prerendered page, and that script cannot import `@/` modules.
- Freshflix card identity is movie + VJ: use `mediaKey`/`releaseSearch` (`media-browsing.ts`) for list keys, dedupe and card links, and `releaseCatalogKey` for catalog lists; `catalogKey` (title + year) stays for TMDB lookups and stream matching. Movie canonical stays `/freshflix/movie/:id` without `?vj=`. Why: each VJ's translation is its own release in feeds and search, but one page for search engines.
- Freshflix search grouping uses the browser-safe `searchResultGroups` helper and the same translation lookup as card badges. Why: single-VJ results must be classified consistently without changing the public movie search service.
- Catalog migrations run offline through `scripts/import_mobifliks_luganda.py`, restrict discovery to category 4's main grid, and merge only exact extracted download links by decoded filename; keep transaction inputs private and posters out of new app entries. Why: preserve releases/parts without guessed media, credential leaks, or source-project asset pointers.
